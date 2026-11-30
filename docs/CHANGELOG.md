# Thay đổi gần nhất

## 30/11/2026 — phân công lại theo công việc và dịch vụ AWS

- Chia gói bàn giao Frontend, Backend và Architecture theo nhiệm vụ/file/service/đầu ra/review; bổ sung workflow nền chung, ba nhánh, PR và release vào bản phân công ngoài repo.
- Gom năm sơ đồ D01–D05 vào SYSTEM_ARCHITECTURE: tổng thể AWS, Web/API, worker/retry, IAM/giám sát, workflow Git/deploy; đối chiếu bốn hình báo cáo tham chiếu.
- Architecture chủ trì bản vẽ, IaC/IAM/CI và release; Frontend/Backend cung cấp flow và nghiệm thu phần mình. Giữ13tài liệu chính; chưa tạo nhánh/push/deploy hoặc đổi CI/runtime trong đợt phân công này.

## 30/11/2026 — dọn tài liệu bàn giao

- Rút docs từ265file còn13tài liệu chính; bỏ khỏi working tree log/ảnh kiểm thử, báo cáo phase, ADR/spec lặp, bản nháp blog và worklog exports. Đã sao lưu/đối chiếu hash trước thay đổi.
- Gom nguồn phạm vi, flow/kiến trúc và deployment; cập nhật trạng thái AWS main2390f68 và bản sửa local R56.
- Sửa README/AGENTS, liên kết và required-docs guard theo bộ tài liệu gọn. Chuyển snapshot giá đang được test dùng sang scripts/measurement, giữ nội dung fixture.
- Cập nhật file phân công ba vai trò theo danh sách file còn lại. Không đổi runtime nghiệp vụ hoặc triển khai AWS trong lần dọn docs.

## 30/11/2026 — giao diện và AWS

- main2390f68 bàn giao code gồm hồ sơ/CV, thông báo và sáng/tối; Basic giữ nhánh backup riêng.
- AWS cập nhật hai Lambda code-only, stack UPDATE_COMPLETE;18canary GET và2statusGET đạt, không migration/service mới.
- R56 local chuyển gợi ý lên trước thư viện CV ở chế độ xem, ẩn khi chỉnh sửa; chưa push/deploy.
- Dọn các nhánh phase cũ theo yêu cầu, giữ main/Basic và thay đổi chưa commit.
