# Match JD-CV

Repo mới nhận source từ [JD-Match-Cv](https://github.com/HauTrungThanh/JD-Match-Cv). Nguồn và snapshot ở [SOURCE.md](SOURCE.md).

## Nền init

Node.js >=22.13. Bộ nền gồm cấu hình dependency/build/lint, React entry, Node HTTP/static/health, shared contracts và hai declaration backend mà frontend cần.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run build
npm.cmd start
```

Mở http://127.0.0.1:4174/. Backend init chỉ có GET/HEAD static và /api/health; API nghiệp vụ được nhập ở nhánh backend.

Kiểm tra cú pháp khi sửa entry: `node --check backend/index.mjs`. Lint/build/type/security scripts đã có; test/worker/package AWS được thêm khi nhập phần backend và architecture.

## Ba nhánh nhập source

| Nhánh | Thành viên phụ trách | Phần nhập |
|---|---|---|
| frontend | Frontend | UI/assets, static scripts, DESIGN_SYSTEM |
| backend | Backend | API/domain/storage/worker/tests, shared, API/data/processing/matching docs |
| architecture | Architecture | IaC/IAM, CI/package, vận hành/release, tài liệu và sơ đồ |

Ba nhánh cùng tách từ commit init. Mỗi người tự commit/push phần import được giao; mở PR vào main. Có thể chuẩn bị song song, tích hợp Backend trước Frontend; Architecture chốt CI/release sau khi hai phần đã ghép.

Source hiện chỉ là nền init; chưa có toàn bộ tính năng sản phẩm, chưa deploy AWS. Bản phân công chi tiết và bộ source từng người được bàn giao riêng.
