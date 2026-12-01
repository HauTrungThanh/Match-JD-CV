# Trạng thái bàn giao

Repo mới: https://github.com/HauTrungThanh/Match-JD-CV. Init nền chung: 5c9c0b8d813dea8d817c9b0560b9c305ae08453b. Các SHA và biên bản AWS cũ trong tài liệu là bằng chứng của JD-Match-Cv; repo mới chưa deploy AWS.

Cập nhật30/11/2026, Asia/Saigon. Code và kết quả thực sự chạy là nguồn trạng thái; không dùng tên phase/branch làm bằng chứng hoàn thành.

| Phần | Trạng thái | Bằng chứng/giới hạn |
|---|---|---|
| Source main repo cũ | 2390f6897a3f830c53497370ea0a9df41a280e0e | Giữ lịch sử và Basic backup46b4cdc |
| Local gate trước deploy main | Đạt | Node22.23.5 lint/types/77tests/build; source guard0findings; package/import36modules; SAM hợp lệ |
| AWS main2390f68 | Đã triển khai | UPDATE_COMPLETE11:24:25 ngày30/11; hai Lambda hash khớp ZIP;18canary GET +2statusGET |
| Bản sửa gợi ý R56 | Local, chưa commit/push/deploy | ProfilePage chỉ hiện gợi ý ở chế độ xem và trước CV library; lint/TypeScript/build đạt; tests/browser chưa chạy lại |
| Nhánh Git | Đã dọn theo yêu cầu | Xóa14nhánh phase local và10remote; GitHub còn main và backup/basic-before-intermediate; bản sửa local giữ nguyên |
| Tài liệu bàn giao | Đã rút gọn | Giữ13tài liệu chính; log/phase reports/ADR lịch sử/spec trùng/blog/worklog exports đã sao lưu ngoài repo; 13required docs/38liên kết Markdown hợp lệ,36runtime modules khớp source/import; lint đạt |

Phạm vi/gaps ở [PROJECT_SCOPE](PROJECT_SCOPE.md). Giới hạn nghiệm thu cloud và quy trình triển khai ở [DEPLOYMENT_GUIDE](DEPLOYMENT_GUIDE.md). Chưa nghiệm thu toàn bộ Intermediate, admin moderation/matching V2/cloud document worker và authenticated cloud flows vẫn có phần chưa hoàn tất.

## Phân công

Nhánh dự kiến frontend/backend/architecture tách từ cùng mốc nền main. Ba người tự commit/push phần thực sự thực hiện; architecture chuyên trách sơ đồ flow và tích hợp hạ tầng/release. Việc chia trách nhiệm không sửa tác giả hoặc lịch sử cũ. Ba nhánh local của repo mới đã tạo tại init5c9c0b8; chưa có commit import của thành viên.

Bản phân công ngoài repo đã chia nhiệm vụ FE01–FE04, BE01–BE04, AR01–AR05; mỗi nhiệm vụ có file/service, đầu ra và điều kiện nghiệm thu dự kiến. [SYSTEM_ARCHITECTURE](SYSTEM_ARCHITECTURE.md) chứa ma trận dịch vụ AWS và năm sơ đồ D01–D05. Architecture chủ trì IaC/IAM/CI, vẽ sơ đồ và điều phối deploy; Frontend/Backend cung cấp flow, review và kiểm tra phần mình. Các nhiệm vụ/điều kiện trong kế hoạch chưa phải bằng chứng đã thực hiện; CI trigger ba nhánh mới đã sửa trong gói source Architecture, chờ người phụ trách review/commit/push.
