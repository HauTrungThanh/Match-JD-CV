# Match JD-CV

Repo mới nhập từ JD-Match-Cv. Xem SOURCE.md để đối chiếu source base và snapshot. Các SHA/biên bản AWS trong tài liệu là bằng chứng của repo nguồn, không phải lịch sử commit của repo mới.


Ứng dụng tuyển dụng: khách xem việc làm, ứng viên quản lý CV/nộp đơn, HR quản lý tin và đánh giá theo tiêu chí nội bộ.

## Chạy nhanh

Node.js >=22.13; baseline đã kiểm tra bằng22.23.5. Chạy local không cần AWS:

```powershell
git clone --branch main https://github.com/HauTrungThanh/Match-JD-CV.git
cd Match-JD-CV
npm.cmd ci --ignore-scripts
npm.cmd run demo
```

Mở [http://127.0.0.1:4175/](http://127.0.0.1:4175/). Demo tạo tài khoản và dữ liệu giả trên máy nhận. Chạy bình thường: npm.cmd run build rồi npm.cmd start, cổng4174. SQLite/CV/credentials local nằm trong .local và không được bàn giao qua Git.

Repo mới chưa được deploy lên AWS. Các URL, chi phí và kết quả AWS trong tài liệu mô tả deployment của repo nguồn, không phải deployment từ repo mới.

## Chức năng và stack

- React19/TypeScript/Vite/CSS; Node22 ESM backend.
- Auth/session, công ty/HR membership, public jobs, hồ sơ cá nhân/nghề nghiệp.
- CV PDF/DOCX/version riêng tư; JD drafts cần xác nhận; đơn giữ bản CV/JD đã nộp.
- ATS bốn trạng thái/history, thông báo và trao đổi theo đơn.
- Rubric keyword/evidence cho HR và gợi ý opt-in theo JD công khai; chưa có model training/semantic hoặc engine V2 mới hoàn chỉnh.
- SQLite/private files local; DynamoDB/S3 cloud. Lambda Function URL phục vụ web/API, Streams kích hoạt PDF review worker, SQS nhận metadata lỗi.

## Cấu trúc

```text
frontend/   UI theo feature, API client, style và assets
backend/    API, quyền, nghiệp vụ, storage, parser/worker và tests
shared/     Workflow, ngày/hạn và HTTP helper dùng chung
infra/      SAM/CloudFormation templates
scripts/    Build/package, quality, dữ liệu và measurement tools
docs/       13 tài liệu bàn giao, một nguồn cho mỗi nội dung
```

## Tài liệu

Bắt đầu ở [docs/README.md](docs/README.md). Xem [phạm vi](docs/PROJECT_SCOPE.md), [kiến trúc/flow](docs/SYSTEM_ARCHITECTURE.md), [API](docs/API_DOCUMENTATION.md), [dữ liệu](docs/DATA_MODEL.md), [bảo mật](docs/SECURITY_DESIGN.md), [chạy/deploy](docs/DEPLOYMENT_GUIDE.md) và [trạng thái bàn giao](docs/PROGRESS.md).

## Kiểm tra

```powershell
npm.cmd run check
npm.cmd run check:security
npm.cmd run package:aws
node scripts/check-local-foundation.mjs
```

GitHub Actions chỉ kiểm tra/đóng gói; không tự deploy. Chạy `npm run check` sau khi ghép đủ ba nhánh; xem [giới hạn bằng chứng](docs/TESTING_STRATEGY.md).

## Làm việc nhóm

Ba nhánh frontend/backend/architecture cùng tách từ init; main hiện vẫn ở commit scaffold cho tới khi các nhánh được review và tích hợp. Mỗi người tự commit/push phần thực sự làm trên nhánh riêng; architecture phụ trách IaC, CI và release/deploy.

Thay đổi AWS cần kết quả kiểm thử, diff/dự toán/rollback và duyệt đúng đợt. Không commit secrets, dữ liệu cá nhân hoặc log xuất lịch sử. Quy tắc tiếp tục ở [AGENTS.md](AGENTS.md).
