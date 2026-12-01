# Match JD-CV

Match JD-CV là ứng dụng tuyển dụng hỗ trợ khách xem việc làm, ứng viên quản lý hồ sơ/CV và HR quản lý tin tuyển dụng cùng quy trình ứng tuyển.

Mã chạy được lưu trong repo này; ứng dụng không tải mã nguồn từ repo khác khi hoạt động. Một số commit ghi nhận việc nhập và tích hợp mã từ dự án trước. Giữ provenance trong Git history để lịch sử đóng góp chính xác.

## Tính năng hiện có

- Cổng việc làm công khai, tìm kiếm/lọc và trang công ty.
- Đăng nhập/phân quyền; hồ sơ ứng viên, hồ sơ nghề nghiệp và thư viện CV PDF/DOCX có phiên bản.
- HR quản lý công ty, thành viên, tin tuyển dụng, bản nháp JD và ứng viên.
- Nộp đơn, ATS với lịch sử trạng thái, thông báo và hội thoại theo đơn.
- Trích xuất PDF/DOCX có bằng chứng; rubric nội bộ hỗ trợ HR rà soát, không tự động loại ứng viên.
- Local dùng SQLite và private files; adapter AWS dùng DynamoDB/S3. Hai môi trường không tự đồng bộ.

Các giới hạn của matching, worker và cloud được ghi trong [docs/PROJECT_SCOPE.md](docs/PROJECT_SCOPE.md). Repo hiện chưa được deploy lên AWS.

## Chạy local

Yêu cầu Node.js `>=22.13.0` và npm. Không cần AWS để chạy local.

```powershell
git clone --branch main https://github.com/HauTrungThanh/Match-JD-CV.git
cd Match-JD-CV
npm.cmd ci --ignore-scripts
npm.cmd run demo
```

Mở [http://127.0.0.1:4175/](http://127.0.0.1:4175/). Demo chỉ dùng dữ liệu giả và lưu SQLite, CV cùng thông tin truy cập trong `.local/`. Chạy chế độ thường bằng `npm.cmd run build` rồi `npm.cmd start`; mặc định cổng `4174`.

## Công nghệ và thư mục

- Frontend: React 19, TypeScript, Vite, CSS.
- Backend: Node.js 22 ESM, SQLite local, AWS SDK v3.
- AWS template: SAM/CloudFormation cho Lambda, DynamoDB, S3 và review worker.

```text
frontend/   Giao diện và luồng người dùng
backend/    API, nghiệp vụ, xử lý tài liệu, storage và tests
shared/     Hợp đồng dùng chung giữa frontend/backend
infra/      SAM/CloudFormation templates
scripts/    Kiểm tra, đóng gói và công cụ vận hành
docs/       Tài liệu sản phẩm, dữ liệu, kiến trúc và vận hành
```

## Kiểm tra

```powershell
npm.cmd run check
npm.cmd run check:security
npm.cmd run package:aws
node scripts/check-local-foundation.mjs
```

CI chạy quality gates và đóng gói; không tự deploy AWS.

## Phân công nhóm

| Thành viên | Vai trò | Branch | Phạm vi |
|---|---|---|---|
| Hấu Trung Thành | Thiết kế giao diện | `feat/ui-design` | Luồng người dùng, UI/UX, design system, responsive/accessibility và kiểm tra giao diện. |
| Cao Thái Khang | Quản lý dữ liệu | `feat/auth-profile-docs` | Mô hình dữ liệu, API và quyền truy cập dữ liệu, hồ sơ/CV/đơn ứng tuyển, lưu trữ và tính nhất quán. |
| Đỗ Anh Kiệt | Kiến trúc hệ thống | `feat/worker-matching-comm` | Kiến trúc ứng dụng/AWS, sơ đồ, IaC, CI, triển khai, giám sát và rollback. |

`main` là nhánh tích hợp. Mỗi thành viên làm việc trên branch được phân công và phối hợp review thay đổi liên quan.

## Tài liệu

Bắt đầu tại [docs/README.md](docs/README.md). Xem [phạm vi](docs/PROJECT_SCOPE.md), [kiến trúc](docs/SYSTEM_ARCHITECTURE.md), [API](docs/API_DOCUMENTATION.md), [mô hình dữ liệu](docs/DATA_MODEL.md), [bảo mật](docs/SECURITY_DESIGN.md), [triển khai](docs/DEPLOYMENT_GUIDE.md) và [kiểm thử](docs/TESTING_STRATEGY.md).

Không commit credentials, CV thật hoặc dữ liệu cá nhân. AWS deploy cần review riêng về quyền, chi phí và rollback.
