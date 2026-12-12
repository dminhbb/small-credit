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

### Chuyển dữ liệu từ Supabase xuống Postgres local
Lưu ý: `npx prisma migrate deploy` **không** tạo được schema trên CSDL rỗng (migration hiện có chỉ sửa bảng đã tồn tại). Cách tạo schema là nạp bản export từ Supabase.

Khai báo trong `.env.local`:
- `DIRECT_URL`: "Direct connection" của Supabase (nguồn, chỉ đọc).
- `DATABASE_URL_LOCAL`: CSDL Postgres local, đã tạo sẵn và còn rỗng (đích).
- `PG_BIN`: thư mục chứa `pg_dump`/`psql` nếu chúng không có trong PATH, ví dụ `D:/PORTABLE/pgsql/bin`.

```
npm run db:export -- db-export.sql     # dump schema public từ DIRECT_URL
npm run db:import -- db-export.sql     # nạp vào DATABASE_URL_LOCAL (chỉ localhost, phải rỗng)
npm run db:verify                      # đối chiếu số dòng và tổng các cột số
```

Sau đó đặt `DATABASE_URL` bằng giá trị của `DATABASE_URL_LOCAL`. File dump chứa dữ liệu thật và hash mật khẩu: **không commit** (`db-export*.sql` đã nằm trong `.gitignore`).

Cảnh báo: Prisma CLI và `npm run seed` chỉ đọc file `.env`, không đọc `.env.local`. Kiểm tra `DATABASE_URL` trong `.env` trước khi chạy, tránh ghi nhầm vào production.

## Đóng gói bản portable (standalone) để chạy trên máy khác
`next.config.ts` đã bật `output: "standalone"`. Chạy:
```
npm run build:portable
```
Script [scripts/build-portable.mjs](scripts/build-portable.mjs) sẽ `next build` rồi copy thêm `public/`, `.next/static`, `prisma/` vào `.next/standalone` (Next.js không tự copy các phần này). Kết quả là một thư mục gói gọn (đã kiểm tra: có sẵn `node_modules` cần thiết gồm `@prisma/client`, `.prisma/client` — dùng WASM query compiler chứ không phải binary native, nên **không kén hệ điều hành đích** — và driver `pg`).

Cách mang sang máy khác:
1. Copy/zip nguyên thư mục `.next/standalone` sang máy đích.
2. Cài Node.js (khuyến nghị cùng major version) trên máy đích — không cần cài lại `npm install`.
3. Cài PostgreSQL trên máy đích, tạo DB rỗng, rồi nạp dữ liệu bằng `npm run db:import` (xem mục trên) — chạy trên một máy có mã nguồn và `npm`, với `DATABASE_URL_LOCAL` trỏ vào Postgres của máy đó.
4. `server.js` **tự đọc file `.env`** cạnh nó. Bản build hiện chép cả `.env` của máy build vào `.next/standalone`, nên **phải xoá/thay file đó** trước khi mang đi: cần tối thiểu `DATABASE_URL` (Postgres local của máy đích), và tuỳ chọn `AUTH_BACKUP_PASSWORD_*`. Không cần biến Supabase nào.
5. Chạy: `node server.js`. Mặc định server nghe trên mọi card mạng; đặt `HOSTNAME=127.0.0.1` để chỉ máy đó truy cập được. `PORT` phải đặt ở biến môi trường của shell, không đặt trong `.env`.

Đã build thử và chạy `node server.js` thành công (trả về HTTP 200 ở `/login`) để xác nhận bản standalone tự chạy được, không thiếu file.
