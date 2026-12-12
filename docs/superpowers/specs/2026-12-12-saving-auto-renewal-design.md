# Tự gia hạn sổ tiết kiệm đến hạn

## Mục đích
Sổ đến hạn mà chủ sổ không tất toán được tự gia hạn, thay vì tiếp tục cộng dồn lãi theo mức cũ mà không bao giờ được trả.

## Quy tắc (đã duyệt)
- **Nhập gốc:** lãi của kỳ đã đáo hạn cộng vào gốc còn lại.
- **Kỳ hạn** giữ như cũ, kỳ mới bắt đầu từ ngày đáo hạn.
- **Lãi suất** kỳ mới lấy theo chính sách áp dụng tại ngày đáo hạn (khuyến mãi → theo thời kỳ → cơ bản). Lãi suất cơ bản dùng khi rút sớm cũng lấy lại.
- **Rút trước hạn** trong kỳ mới: lãi cơ bản tính từ ngày gia hạn.
- **Thời điểm chạy:** khi có người mở ứng dụng hoặc rút sổ (không có tác vụ nền). Tính lùi đúng ngày đáo hạn, qua được nhiều kỳ.
- **Sổ đang quá hạn** được tính lại từ ngày đáo hạn; lãi cộng theo mức cũ sau ngày đó bị thay thế. Lãi suất quá khứ lấy từ các chính sách hiện còn bật.
- Không ghi lặp lịch sử, không gia hạn hai lần khi nhiều request đồng thời.

## Phương án đã cân nhắc
- **Nhập gốc** (chọn): tiền không tự rời sổ, không cần giao dịch trên tài khoản thanh toán.
- Trả lãi về tài khoản thanh toán, gia hạn gốc: người dùng không chọn.

## Cách làm
- Toàn bộ nằm trong `accrueSavingUntilToday` (`src/lib/savings-service.ts`), nơi mọi luồng đã gọi. Khoá dòng sổ (`FOR UPDATE`) trong transaction.
- Đến hạn khi ngày (UTC) của `maturityDate` ≤ hôm nay. Ngày đáo hạn vẫn thuộc kỳ cũ.
- Không đổi schema: kỳ mới ghi vào `startDate`, `maturityDate`, `interestRate`, `basicInterestRateAtOpen`; ngày mở ban đầu vẫn ở `createdAt`, `principalInitial` giữ nguyên.
- Lịch sử thêm sự kiện `AUTO_RENEWAL`.
- Nếu không xác định được lãi suất (≤ 0) thì dừng cộng lãi tại ngày đáo hạn, chưa gia hạn.

## Ngoài phạm vi
Khoản vay quá hạn; lãi tiết kiệm không trừ từ Quỹ (như hiện nay); cộng tháng tràn cuối tháng (31/12 + 2 tháng).
