# Nguồn code chuyển sang Match-JD-CV

- Repo nguồn: https://github.com/HauTrungThanh/JD-Match-Cv
- Repo đích: https://github.com/HauTrungThanh/Match-JD-CV
- Source base: 2390f6897a3f830c53497370ea0a9df41a280e0e.
- Snapshot local ngày30/11/2026: docs đã rút còn13file; gồm bản sửa profile R56 chưa có trên source base.
- Snapshot manifest SHA256: 57852854a0e93127f746863b8e239f432c2124caf7dcfbb863f3020cb38dab86
- Tổng227file nguồn, chia Frontend98 / Backend95 / Architecture34 trước khi trừ phần nền đã có.

Repo mới có lịch sử import riêng. Commit init tạo nền tối thiểu; ba thành viên tự nhập, rà soát, commit và push phần được giao. Commit import ghi rõ nguồn JD-Match-Cv; lịch sử/tác giả của repo cũ giữ nguyên tại repo nguồn.

Danh mục/hash và ba bộ source được chuẩn bị ngoài repo mới. Không chuyển credentials, .env, database/CV cá nhân, node_modules, dist, .git cũ, log/phase reports hoặc backup vào Git.

AWS đang chạy vẫn là triển khai của source cũ; tạo repo mới không triển khai hoặc đổi tài nguyên cloud.
