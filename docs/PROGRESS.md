# Tiến độ & Trạng thái dự án

Cập nhật: 30/11/2026 (`Asia/Ho_Chi_Minh`). Mọi trạng thái đều căn cứ trên mã nguồn hiện tại và kết quả kiểm thử thực tế.

| Hạng mục | Trạng thái | Ghi chú thực tế |
|---|---|---|
| Kiểm tra cục bộ (`lint`, `check:types`, `test`, `build`) | Đạt | Node.js 22.x LTS; 77 unit tests đạt; source security guard 0 findings; Vite build + nén Brotli/Gzip thành công |
| Hạ tầng AWS (`infra/template.yaml`, `infra/artifacts.yaml`) | Hoàn thiện | 2 Lambda (`ApiFunction`, `ReviewWorker`), Function URL, DynamoDB + 2 GSI + Streams, S3 private (`CvBucket`, `ArtifactBucket`), SQS DLQ, CloudWatch Logs 7 ngày + 3 Alarms |
| Giao diện Hồ sơ & Gợi ý việc làm | Đạt | Mục gợi ý việc làm hiển thị ở chế độ xem, đặt trước thư viện CV và ẩn khi đang chỉnh sửa; hỗ trợ dark/light theme |
| Tài liệu kỹ thuật (`docs/`) | Hoàn thiện | Giữ bộ tài liệu chính gọn gàng, bám sát mã nguồn và phạm vi thực tế |

## Phạm vi phân công thành viên

| Thành viên | Phụ trách chính |
|---|---|
| **Hấu Trung Thành** | Core API, Jobs/Companies, DynamoDB Storage, Hạ tầng AWS IaC (`infra/template.yaml`), CI & Điều phối triển khai |
| **Cao Thái Khang** | Frontend UI/Design System, Xác thực & Hồ sơ/Thư viện CV, Xử lý tài liệu PDF/DOCX, Đóng gói Lambda & `infra/artifacts.yaml` |
| **Đỗ Anh Kiệt** | Review Worker bất đồng bộ, Matching Engine/Rubric, Taxonomy kỹ năng, Trao đổi ứng viên–HR & Đo lường |

Xem chi tiết phạm vi tại [PROJECT_SCOPE.md](PROJECT_SCOPE.md) và chiến lược kiểm thử tại [TESTING_STRATEGY.md](TESTING_STRATEGY.md).
