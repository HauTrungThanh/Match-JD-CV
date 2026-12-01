# Chạy local và triển khai AWS

Repo mới: https://github.com/HauTrungThanh/Match-JD-CV. Init nền chung: 5c9c0b8d813dea8d817c9b0560b9c305ae08453b. Các SHA và biên bản AWS cũ trong tài liệu là bằng chứng của JD-Match-Cv; repo mới chưa deploy AWS.

## Local

Node.js >=22.13; baseline đã kiểm tra bằng22.23.5. Tại root repo:

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run build
npm.cmd start
```

Mở http://127.0.0.1:4174/. Demo dùng npm.cmd run demo và cổng4175; tài khoản/dữ liệu mẫu được tạo tại máy nhận. SQLite/private files nằm trong .local bị Git bỏ qua. Không sao chép credentials/CV/database cá nhân khi bàn giao.

Local HR bootstrap dùng JD_ADMIN_EMAIL/JD_ADMIN_PASSWORD cho kho dữ liệu mới. Operator local dùng JD_OPERATOR_EMAIL/JD_OPERATOR_PASSWORD, optional JD_OPERATOR_CV_READ=true khi tạo mới; không nâng quyền account đã có và chưa có provisioning operator cloud. Các giá trị nhạy cảm chỉ nhập qua môi trường/quản lý secrets, không commit.

## Bản AWS đã kiểm chứng

- Region ap-southeast-1, stack jd-match-cv-demo; source2390f6897a3f830c53497370ea0a9df41a280e0e.
- Change set main-2390f68-20261130 hoàn tất UPDATE_COMPLETE lúc11:24:25 ngày30/11/2026 giờ Việt Nam.
- Chỉ hai Lambda đổi Code.S3Key, không replacement/IAM/config/data migration. Hai function Active/Successful và hash ZIP khớp klFH4TP3nR4XIwu9oOOziMZnwATpV26i2zzg7w8lEGE=.
- 18public/guest canary GET đạt, thêm2GET trạng thái; tổng20requests theo giới hạn đã duyệt. Index/assets/theme.js khớp build, guest bị chặn private API,54tin giả công khai.
- Không dùng kết quả GET này làm bằng chứng đăng nhập/CV/HR/worker cloud end-to-end hoặc load test.

[Website AWS](https://rzknkxhn4fzh7jyinbmeckhtba0mwxmp.lambda-url.ap-southeast-1.on.aws/).

AWS dùng DynamoDB on-demand/2GSI/TTL/Streams, S3 private CV/logo, API Lambda512MB/30s, worker512MB/60s, Node22/x86_64; SQS failure destination, ba alarm và logs7ngày. Alarm chưa SNS action. Budget5USD/tháng là cảnh báo account-wide, không hard cap.

## Chuẩn bị lần cập nhật tiếp

1. Xác định account/region/stack, source SHA và diff tài nguyên; chỉ đọc các trường cần thiết, không dump secrets hoặc Lambda environment.
2. Kiểm tra local, build, package/import và SAM template. Ghi giới hạn nghiệm thu và giữ artifact/template rollback.
3. Trình dự toán theo giá region có nguồn/ngày, giả định requests/duration/bytes/storage và điều kiện dừng. Phân biệt dự toán, usage đo được và Billing.
4. Chủ dự án duyệt đúng phạm vi trước upload/change set/execute, seed/backfill/IAM/migration hoặc cloud load test.
5. Tạo change set, rà Add/Remove/Replacement và template diff; giữ tham số cũ bằng UsePreviousValue nếu không đổi. Theo dõi events và function update status.
6. Kiểm tra có giới hạn đã duyệt, đối chiếu code hash, thu biên bản và trạng thái; rollback trong phạm vi được duyệt nếu lỗi.

Các bước chuẩn bị local:

```powershell
npm.cmd run check
npm.cmd run check:security
npm.cmd run package:aws
node scripts/check-local-foundation.mjs
sam validate --lint --template-file infra/template.yaml --region ap-southeast-1
```

AWS CLI/SAM CLI cần cài từ nguồn chính thức. Phiên máy hiện có thể nạp bằng scripts/aws-env.ps1 -ProjectCredentials với profile jdmatch-deploy; script chỉ cấu hình đường dẫn phiên, không đọc/in cache. Khi hết phiên, đăng nhập bằng luồng AWS CLI của chủ tài khoản; không gửi key/token/mã xác nhận vào chat/Git.

scripts/aws-rollout-canary.mjs kiểm tra GET tuần tự, tối đa20requests/5phút, cần dist đúng bản deploy để đối chiếu hash. scripts/aws-deployment-status.ps1 có thêm2GET công khai; phải tính cả hai trong hạn mức được duyệt.

## Chi phí và rollback

Đợt main2390f68 dự toán khoảng0,0083USD, dự phòng0,05USD; không phải Billing hoặc hard cap. Chi phí tài nguyên/traffic hiện hữu vẫn theo sử dụng. Snapshot giá cũ dùng làm input ví dụ ở scripts/measurement/prices-snapshot.json; phải tra giá mới khi duyệt triển khai khác.

Giữ template/code artifact baseline; CloudFormation rollback mặc định không thay backup dữ liệu. Khôi phục code bằng change set/revert có review, bảo toàn DB/S3 và dữ liệu phát sinh. Bucket artifact có lifecycle30ngày, cần kiểm tra gói rollback còn tồn tại trước dùng. Không xóa tài nguyên/dữ liệu nếu chưa có yêu cầu và backup phù hợp.
