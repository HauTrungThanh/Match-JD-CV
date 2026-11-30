# Match JD-CV

Nền tảng hỗ trợ tuyển dụng và đối chiếu hồ sơ ứng viên (CV) với mô tả công việc (JD) theo kiến trúc Serverless trên AWS. Hệ thống phục vụ 3 nhóm người dùng chính: **Khách xem tin**, **Ứng viên** (quản lý hồ sơ, thư viện CV và nộp đơn) và **Nhà tuyển dụng / HR** (quản lý tin tuyển dụng theo công ty, chấm đối chiếu CV theo bộ tiêu chí nội bộ và theo dõi quy trình tuyển dụng).

---

## 1. Tính năng chính

- **Cổng việc làm công khai:** Tra cứu, tìm kiếm, lọc việc làm theo vị trí/địa điểm/kinh nghiệm, phân trang và xem thông tin công ty; dữ liệu công khai được tách hoàn toàn khỏi tiêu chí đánh giá (rubric) và ghi chú nội bộ của HR.
- **Tài khoản & Phân quyền theo công ty:** Đăng ký/đăng nhập theo phiên (session) xác thực tại backend, tách biệt ranh giới dữ liệu giữa các vai trò (`guest`, `candidate`, `recruiter`, `administrator`) và từng doanh nghiệp.
- **Hồ sơ nghề nghiệp & Thư viện CV:** Hỗ trợ tải lên, quản lý phiên bản CV (`PDF`, `DOCX`), trích xuất nội dung có cấu trúc và gợi ý việc làm theo cơ chế chủ động bật (opt-in) dựa trên JD công khai.
- **Đối chiếu CV–JD & Quy trình ATS:**
  - Khi ứng viên nộp CV PDF, hệ thống lưu bản sao CV và snapshot tiêu chí JD bất biến để đảm bảo tính nhất quán khi đánh giá.
  - Luồng xử lý bất đồng bộ trích xuất văn bản, đối chiếu từ khóa/bằng chứng theo rubric nội bộ và ghi trạng thái cần HR xác nhận (không tự động loại ứng viên).
  - Quy trình trạng thái tuyển dụng một chiều (chặn chuyển lùi), lưu lịch sử thay đổi, thông báo và trao đổi trực tiếp theo từng đơn ứng tuyển.

---

## 2. Kiến trúc & Công nghệ

- **Frontend:** React 19, TypeScript, Vite, CSS (tích hợp dark/light theme, nén tĩnh Brotli/Gzip).
- **Backend:** Node.js 22 (ESM), kiểm thử bằng Node Test Runner, lưu trữ local bằng SQLite và cloud bằng AWS SDK v3.
- **Hạ tầng AWS (AWS SAM / CloudFormation):**
  - **AWS Lambda + Function URL (`ApiFunction`):** Node.js 22 (`x86_64`, 512 MB, timeout 30s) phục vụ đồng thời giao diện web tĩnh và REST API trên cùng origin; `AuthType: NONE` ở lớp transport, toàn bộ xác thực và phân quyền kiểm soát tại backend.
  - **Amazon DynamoDB (`JobTable`):** Chế độ On-Demand với 2 GSI (`scope`, `secondary`), TTL (`expires`) và DynamoDB Streams (`KEYS_ONLY`) kích hoạt luồng xử lý đơn mới.
  - **Amazon S3 (`CvBucket` & `ArtifactBucket`):** Tách riêng bucket lưu CV/logo riêng tư và bucket chứa gói triển khai; bật Block Public Access, SSE-S3 (`AES256`), `BucketOwnerEnforced` và chính sách bắt buộc TLS.
  - **AWS Lambda (`ReviewWorker`) & Amazon SQS (`ReviewFailureQueue`):** Xử lý bất đồng bộ đơn ứng tuyển PDF qua Event Source Mapping (lọc `INSERT` tiền tố `application:`, batch 1, retry 3 lần, `ReportBatchItemFailures`), chuyển metadata lỗi sang SQS (retention 14 ngày).
  - **AWS IAM & Amazon CloudWatch:** Tách riêng 2 execution role theo nguyên tắc quyền tối thiểu (Least Privilege); lưu log 7 ngày kèm 3 CloudWatch Alarms (`ReviewErrorsAlarm`, `ReviewBacklogAlarm`, `ReviewDeadLettersAlarm`).

> *Phạm vi triển khai hiện tại không sử dụng API Gateway, CloudFront, Cognito, VPC/NAT Gateway hay dịch vụ OCR/ML.*

---

## 3. Cấu trúc thư mục

```text
frontend/   Giao diện React theo từng tính năng, API client, CSS và tài nguyên tĩnh
backend/    API, xác thực/phân quyền, xử lý CV PDF/DOCX, matching, storage, worker và tests
shared/     Contract dùng chung (workflow trạng thái, ngày/hạn nộp, HTTP helpers)
infra/      Template hạ tầng AWS SAM / CloudFormation (template.yaml, artifacts.yaml)
scripts/    Script build, nén static, đóng gói Lambda, kiểm tra bảo mật và seed dữ liệu
docs/       Tài liệu kỹ thuật về phạm vi, giao diện, pipeline xử lý, thuật toán và kiểm thử
```

---

## 4. Chạy nhanh ở môi trường Local

**Yêu cầu:** `Node.js 22.x LTS` (`>= 22.13.0`), `npm`, `Git`. Chạy local không cần tài khoản AWS.

```powershell
git clone https://github.com/HauTrungThanh/Match-JD-CV.git
cd Match-JD-CV
npm.cmd ci --ignore-scripts
npm.cmd run demo
```

- Mở trình duyệt tại: `http://127.0.0.1:4175/`
- Chế độ `--demo` tự tạo dữ liệu việc làm và tài khoản dùng thử ngay trên máy cục bộ trong thư mục `.local/` (đã được loại trừ khỏi Git).
- Để chạy bản build thông thường (không bật tài khoản demo nhanh):
  ```powershell
  npm.cmd run build
  npm.cmd start
  ```
  *(mặc định lắng nghe tại `http://127.0.0.1:4174/`)*.

---

## 5. Kiểm thử & Đóng gói

```powershell
npm.cmd run check
npm.cmd run check:security
npm.cmd run package:aws
```

- `npm.cmd run check`: Chạy tuần tự ESLint (`--max-warnings=0`), TypeScript (`tsc --noEmit`), toàn bộ unit test và build Vite kèm nén Brotli/Gzip.
- `npm.cmd run check:security`: Quét các mẫu rủi ro bảo mật/lộ khóa trong mã nguồn.
- `npm.cmd run package:aws`: Tạo gói triển khai `.aws-build/` chứa `dist/`, runtime backend và production dependencies (khuyến nghị chạy bằng **Node.js 22.x LTS**).
- GitHub Actions trong `.github/workflows/local-quality.yml` chỉ chạy kiểm tra chất lượng và đóng gói, không tự động deploy lên AWS.

---

## 6. Triển khai & Dọn tài nguyên trên AWS

**Yêu cầu:** `AWS CLI v2`, `AWS SAM CLI`, phiên đăng nhập tạm thời hợp lệ (không hard-code Access Key hoặc mật khẩu trong mã nguồn).

1. **Tạo stack bucket artifact (`infra/artifacts.yaml`):**
   ```powershell
   aws cloudformation deploy --template-file infra/artifacts.yaml --stack-name match-jd-cv-artifacts --region <region>
   ```
2. **Đóng gói và triển khai ứng dụng (`infra/template.yaml`):**
   ```powershell
   npm.cmd run build
   npm.cmd run package:aws
   sam deploy --guided --template-file infra/template.yaml --stack-name match-jd-cv --region <region> --capabilities CAPABILITY_IAM
   ```
3. **Khởi tạo dữ liệu mẫu cho môi trường lab (nếu cần):**
   ```powershell
   node scripts/seed-aws.mjs --table <TableName> --bucket <CvBucketName> --admin-email hr.admin@jdmatch.example --seed-demo
   ```
4. **Dọn tài nguyên sau khi thử nghiệm (Cleanup):**
   - Làm rỗng `CvBucket` trước khi xóa stack ứng dụng (`match-jd-cv`) để tránh lỗi `BucketNotEmpty`.
   - Sau khi xóa stack `match-jd-cv-artifacts`, kiểm tra và làm rỗng/xóa thủ công `ArtifactBucket` (do bucket có `DeletionPolicy: Retain`).

---

## 7. Tài liệu kỹ thuật

- [Phạm vi dự án](docs/PROJECT_SCOPE.md)
- [Hệ thống thiết kế giao diện](docs/DESIGN_SYSTEM.md)
- [Quy trình xử lý tài liệu CV/JD](docs/PROCESSING_PIPELINE.md)
- [Thuật toán đối chiếu & Rubric](docs/MATCHING_ALGORITHM.md)
- [Chiến lược kiểm thử](docs/TESTING_STRATEGY.md)
- [Tiến độ thực hiện](docs/PROGRESS.md)
- [Lịch sử thay đổi](docs/CHANGELOG.md)

---

## 8. Thành viên thực hiện

| Thành viên | Phụ trách chính |
|---|---|
| **Hấu Trung Thành** | Core API, Jobs/Companies, DynamoDB Storage, Hạ tầng AWS IaC (`template.yaml`), CI & Điều phối triển khai |
| **Cao Thái Khang** | Frontend UI/Design System, Xác thực & Hồ sơ/Thư viện CV, Xử lý tài liệu PDF/DOCX, Đóng gói Lambda & `artifacts.yaml` |
| **Đỗ Anh Kiệt** | Review Worker bất đồng bộ, Matching Engine/Rubric, Taxonomy kỹ năng, Trao đổi ứng viên–HR & Đo lường |

---

## 9. Nguyên tắc bảo mật

- Tuyệt đối không commit thông tin đăng nhập, AWS Access Key, cookie, `.env`, cơ sở dữ liệu `.local/` hoặc CV thật lên GitHub.
- Mọi kiểm thử cục bộ và trên môi trường lab chỉ sử dụng tài khoản và tệp CV giả lập.
