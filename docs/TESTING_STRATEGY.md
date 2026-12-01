# Kiểm tra và giới hạn bằng chứng

## Lệnh local

| Lệnh | Phạm vi |
|---|---|
| npm.cmd run lint | ESLint JS/TS |
| npm.cmd run check:types | TypeScript |
| npm.cmd test | Node built-in tests trong backend/tests, SQLite/files tạm và dữ liệu giả |
| npm.cmd run build | TypeScript, Vite và nén Brotli/gzip static |
| npm.cmd run check | Lint + types + tests + build |
| npm.cmd run check:security | Source guard theo signature giới hạn, không phải pentest |
| npm.cmd run package:aws | Gói local runtime, chưa upload/deploy |
| node scripts/check-local-foundation.mjs | Tài liệu/liên kết local và source/import/hash packaged runtime, không gọi AWS |

GitHub Actions ở .github/workflows/local-quality.yml dùng Node22.23.5/lockfile, quyền contents:read, không AWS credentials/OIDC/deploy. Remote CI cần xác minh riêng.

## Trường hợp quan trọng

- Auth/ownership: guest, sai role, khác candidate/company, revoked session/membership, private projection.
- Ngày/tin: mốc giờ Việt Nam, deadline invalid/expired, job closed/archive, apply/close race.
- CV/JD: PDF/DOCX hợp lệ/lỗi/quá giới hạn/scan, immutable versions, alias/evidence/unknown, confirm JD.
- CAS/transaction: stale revision, duplicate request, concurrent status, commit-response loss và file cleanup.
- Worker: duplicate event, lease/token, timeout, bounded retry/restart, failed/manual states.
- UI: view/edit/cancel, opt-in, loading/error/empty, keyboard/focus và nội dung responsive.
- Communication: participant scope, opt-out/dedupe, ring/chunk/page bounds và receipt monotonic.

## Kết quả đã ghi nhận

- main2390f68: Node22.23.5 lint/types/77tests/build đạt; package/import36runtime modules và SAM hợp lệ trước deploy.
- Bản sửa R56 local: lint và TypeScript/build đạt; chưa chạy lại tests/browser cho R56.
- Cloud:18GET canary đạt +2GET status, không authenticated CV/HR/worker end-to-end, không load test/Billing.

Fixture bảng giá của readiness-estimate đã chuyển về scripts/measurement/prices-snapshot.json để test không phụ thuộc thư mục log/docs. Log lịch sử được giữ trong bản sao lưu ngoài repo, không tạo lại kết quả kiểm thử sau khi xóa log. Trạng thái gần nhất ở [PROGRESS](PROGRESS.md).
