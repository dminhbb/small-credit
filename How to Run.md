Đã build xong bản hiện tại.
Kết quả:
npm run build -> pass
Production server -> http://localhost:3001
Dev server hiện có -> http://localhost:3000
Bạn có thể mở:
http://localhost:3001
Tài khoản seed hiện còn giữ lại, mật khẩu mặc định:
Admin:      minhd.mbb@gmail.com / <current password>
Bank admin: giang.mbbank@gmail.com / <current password>
Account:    benpoddle@gmail.com / <current password>
Account:    bicorgi@gmail.com / <current password>
Dữ liệu tiền, tiết kiệm, vay, chứng khoán và log đã được xóa/reset về 0, nên app đang ở trạng thái sạch để bắt đầu dùng thật.
Các bước sử dụng thực tế
Đảm bảo database chạy: cài PostgreSQL trực tiếp trên máy (không dùng Docker — xem mục "Cấu hình CSDL theo môi trường" bên dưới) và đảm bảo service Postgres đang chạy.
Chạy bản production:
cd C:\Users\Minh\credit-app
npm run build
npm run start
Mở app:
http://localhost:3000
Việc nên làm ngay sau khi đăng nhập:Đổi mật khẩu các tài khoản mặc định.
Dùng admin tạo/cấu hình bank.
Dùng bank admin tạo account người dùng thật.
Cấu hình lãi suất tiết kiệm/vay.
Nạp tiền ban đầu qua chức năng Nạp tiền tài khoản.
Kiểm tra dashboard bằng tài khoản cấp ACCOUNT.

Trước khi dùng lâu dài:Backup database PostgreSQL định kỳ.
Không dùng npm run dev cho vận hành thật.
Bản build hiện tại đã sẵn sàng để bạn bắt đầu vận hành local.

## Deploy to Vercel + Supabase
1. Tạo một project Supabase và import file SQL `backup_small_credit_supabase_clean.sql` vào database (Supabase chỉ đóng vai trò Postgres hosting — xem mục Authentication bên dưới).
2. Trên Vercel, cấu hình biến môi trường theo `.env.example`.
3. Dùng `DATABASE_URL` trỏ tới Supabase Postgres.

### Authentication
- App dùng cơ chế xác thực **tự viết, không phụ thuộc Supabase Auth (hay next-auth)**. Mật khẩu người dùng lưu ở `User.passwordHash` (bcrypt, cost 12) trong chính CSDL Postgres của app — cho cả local lẫn production. `POST /api/auth/login` so khớp bcrypt, rồi phát hành **session lưu trong DB** (bảng `Session` có sẵn trong schema): token ngẫu nhiên 256-bit, cookie `sc_session` (httpOnly, 60 phút) chỉ giữ token thô, DB chỉ lưu SHA-256 hash của token — lộ DB không tự động lộ được cookie hợp lệ. Xem [src/lib/session.ts](src/lib/session.ts).
- `proxy.ts` và `getServerSession()` ([src/lib/serverSession.ts](src/lib/serverSession.ts)) đều xác thực qua cookie này (không còn gọi Supabase network nào cho auth).
- **Mật khẩu backup (break-glass)** vẫn giữ nguyên như trước: cấu hình `AUTH_BACKUP_PASSWORD_1`, `AUTH_BACKUP_PASSWORD_2`, ... format `username,backup_password`. Nếu bcrypt fail và mật khẩu nhập khớp một trong các biến này, hệ thống vẫn cấp session (cùng cơ chế DB-backed session ở trên) — dùng cho trường hợp khẩn cấp. Xem [src/lib/auth-backup-password.ts](src/lib/auth-backup-password.ts).
- Tạo tài khoản mới ([accounts route](src/app/api/accounts/route.ts)), sửa tài khoản, và reset mật khẩu ([reset-password route](src/app/api/accounts/[id]/reset-password/route.ts)) chỉ còn thao tác trên `User.passwordHash` — không còn bước đồng bộ ra ngoài nào có thể fail độc lập. Reset mật khẩu cũng chủ động xoá mọi session khác của tài khoản đó (`deleteAllSessionsForUser`), buộc đăng nhập lại ở nơi khác.
- Không còn biến môi trường Supabase Auth nào cần thiết (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, ... đã bỏ khỏi `.env.example`) — Supabase, nếu dùng, chỉ còn là nơi lưu `DATABASE_URL` ở production.

## Cấu hình CSDL theo môi trường (local vs production)
Kết nối Prisma chỉ phụ thuộc **một biến duy nhất**: `DATABASE_URL` (xem [src/lib/prisma.ts](src/lib/prisma.ts) và [prisma.config.ts](prisma.config.ts)) — không có logic nào hard-code Supabase, nên chỉ cần set khác nhau theo môi trường:

- **Local / máy đích chạy portable**: cài **PostgreSQL trực tiếp lên máy** (không dùng Docker — `docker-compose.yml` trong repo vẫn còn nhưng không phải hướng đi chính nữa), tạo một database rỗng, rồi trỏ:
  ```
  DATABASE_URL="postgresql://<user>:<password>@localhost:5432/<db_name>?schema=public"
  ```
- **Production (Vercel)**: set biến môi trường `DATABASE_URL` trỏ tới Supabase Postgres như hiện tại — không đổi gì khác.

> Lưu ý: **không nên đổi sang SQLite.** Schema dùng nhiều `Decimal @db.Decimal(18,2)` cho số tiền/lãi suất và nhiều `enum` — cả hai đều không được Prisma hỗ trợ trên SQLite (Decimal mất độ chính xác, enum phải viết lại thành String). Dùng Postgres cho mọi môi trường để giữ đúng behaviour và tránh sai số tiền.

### Tạo schema trên Postgres local mới cài
```
npx prisma migrate deploy
```
Lệnh này tạo đầy đủ bảng/enum theo `prisma/migrations` trên database rỗng vừa tạo — chạy một lần trước khi dùng lần đầu (hoặc sau khi cài đặt PostgreSQL mới trên một máy khác).

### Export / import dữ liệu giữa các CSDL
Hai script dùng `pg_dump`/`psql` (cần cài PostgreSQL client tools — có sẵn khi cài PostgreSQL server) để chuyển dữ liệu giữa Supabase và Postgres local, hoặc giữa 2 máy bất kỳ:
```
npm run db:export -- my-export.sql      # dump DB đang trỏ ở DATABASE_URL
npm run db:import -- my-export.sql      # nạp vào DB đang trỏ ở DATABASE_URL (cần trống)
```
- Script tự đọc `.env.local` rồi `.env`.
- **Nếu `DATABASE_URL` là connection string pooled của Supabase** (`pgbouncer=true`, cổng 6543) — `pg_dump`/`psql` sẽ báo lỗi vì không hỗ trợ tham số đó. Thêm biến `DIRECT_URL` trong `.env.local` = "Direct connection" string của Supabase (cổng 5432, không có `pgbouncer=true`) — 2 script sẽ tự ưu tiên dùng `DIRECT_URL` khi có. Xem `.env.example`.
- Với Postgres local cài trực tiếp (không qua pooler), không cần `DIRECT_URL`.

Quy trình đầy đủ để đưa dữ liệu (ví dụ từ Supabase) xuống một máy local/portable mới:
1. Trỏ `DATABASE_URL`/`DIRECT_URL` về nguồn (Supabase) → `npm run db:export -- data.sql`.
2. Trên máy đích: cài PostgreSQL, tạo DB rỗng, trỏ `DATABASE_URL` vào DB đó.
3. `npm run db:import -- data.sql` để nạp toàn bộ schema + dữ liệu (không cần chạy `prisma migrate deploy` trước, vì file dump đã có sẵn cấu trúc bảng).

## Đóng gói bản portable (standalone) để chạy trên máy khác
`next.config.ts` đã bật `output: "standalone"`. Chạy:
```
npm run build:portable
```
Script [scripts/build-portable.mjs](scripts/build-portable.mjs) sẽ `next build` rồi copy thêm `public/`, `.next/static`, `prisma/` vào `.next/standalone` (Next.js không tự copy các phần này). Kết quả là một thư mục gói gọn (đã kiểm tra: có sẵn `node_modules` cần thiết gồm `@prisma/client`, `.prisma/client` — dùng WASM query compiler chứ không phải binary native, nên **không kén hệ điều hành đích** — và driver `pg`).

Cách mang sang máy khác:
1. Copy/zip nguyên thư mục `.next/standalone` sang máy đích.
2. Cài Node.js (khuyến nghị cùng major version) trên máy đích — không cần cài lại `npm install`.
3. Cài PostgreSQL trên máy đích, tạo DB rỗng, rồi nạp dữ liệu bằng `npm run db:import` (xem mục export/import ở trên) — chạy từ máy dev có sẵn `node_modules`/`npm`, trỏ `DATABASE_URL` vào Postgres của máy đích (qua mạng LAN) hoặc chạy ngay trên máy đích nếu nó cũng có Node.js.
4. Tạo file `.env` cạnh `server.js` trên máy đích. **Quan trọng: `server.js` KHÔNG tự đọc `.env`** — phải set biến môi trường thật (qua `.env` + một tool load dotenv, hoặc set trực tiếp ở OS/PM2/systemd) gồm tối thiểu: `DATABASE_URL` (trỏ vào Postgres local vừa cài ở bước 3), và tuỳ chọn `AUTH_BACKUP_PASSWORD_*` nếu muốn có mật khẩu backup khẩn cấp. Không cần biến Supabase nào — auth hoàn toàn tự chứa, máy đích không cần mạng ra ngoài để đăng nhập được.
5. Chạy: `node server.js` (đổi cổng/host bằng `PORT`, `HOSTNAME`, ví dụ `PORT=8080 node server.js`).

Đã build thử và chạy `node server.js` thành công (trả về HTTP 200 ở `/login`) để xác nhận bản standalone tự chạy được, không thiếu file.
