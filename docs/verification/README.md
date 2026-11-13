# Kết quả xác minh F5–F7 — 13/11/2026

Các kết quả dưới đây được chạy thật trong phiên triển khai, trên container/DB biệt lập để không
reset dữ liệu đang dùng của dự án. Source vẫn ở working tree; chưa có commit SHA cho lần triển khai.

## Môi trường đã dùng

| Thành phần | Kết nối kiểm tra |
| --- | --- |
| Oracle | `localhost:1522/FREEPDB1`, schema `bkmart` trong container kiểm tra riêng |
| MongoDB | `mongodb://localhost:27018/?replicaSet=rs0&directConnection=true`, DB `bkmart_verify_f5f7` |
| API | `http://localhost:4001/api` |
| Newman | `http://[::1]:4001/api`, cùng API, dùng IPv6 loopback |
| Dữ liệu | Seed đầy đủ 2.000 sản phẩm / 5.000 đơn trước khi kiểm tra; fixture mới có ID riêng |

Mật khẩu/token không ghi vào log. Các URI/port trên là cấu hình test lần này, không thay mặc định
của ứng dụng trong `.env` hay collection được bàn giao (`localhost:4000/api`).

Trong môi trường thực thi này một số kết nối qua IPv4 `127.0.0.1` bị `EACCES` không ổn định.
Driver Oracle/Mongo dùng hostname `localhost` đã chạy được; Newman tự chọn IPv4 ở lượt đầu nên
bị lỗi mạng và kéo theo các request thiếu token. Đổi **bản collection tạm để kiểm tra** sang
`http://[::1]:4001/api` thì chạy đạt. Không sửa logic API để bỏ qua lỗi mạng.

## Kết quả cuối

| Lệnh/hạng mục | Kết quả thực tế | Artifact |
| --- | --- | --- |
| `npm run smoke` với các biến môi trường test | **53 passed, 0 failed** | [smoke-f5f7.txt](smoke-f5f7.txt) |
| Newman CLI, collection đầy đủ, `runBackup=false` | **51 HTTP requests, 54 assertions, 0 failures**; thời gian runner 5,8 giây | [newman-f5f7.txt](newman-f5f7.txt) |
| `npm run test:orders` (Node 24, experimental module mocks) | **21 tests passed**, gồm 15 test nghiệp vụ và 6 test helper Oracle | `backend/test/orders.test.js`, `backend/test/oracle-transaction.test.js` |
| `npm run test:topic` | **10 tests passed**, kiểm tra parser SQL và preflight/CLI | `database/sql-script.test.mjs`, `topics/03-transaction/preflight.test.mjs` |
| `backend/scripts/recovery-smoke.js` trên source cuối | **7 checks passed**, DB thật; chạy trong Node container qua mạng Docker nội bộ sau lỗi TCP Windows | [recovery-after-review.txt](recovery-after-review.txt); [recovery-f5f7.txt](recovery-f5f7.txt) giữ lỗi kết nối của lần thử Windows |
| `npm run build -w frontend` | **Pass** | Build production đã chạy trong phiên triển khai |
| `npm run topic -- 03-transaction` | **Pass**, 7 script DB và **6 nhóm × 1.000 checkout**; lượt đầy đủ cuối kết thúc 20:24:47 ngày 13/11/2026 (Asia/Saigon) | [run-status.json](../../topics/03-transaction/results/run-status.json), [checkout-bench.csv](../../topics/03-transaction/results/checkout-bench.csv), [checkout-embedding-bench.csv](../../topics/03-transaction/results/checkout-embedding-bench.csv) |
| Repository giỏ lớn, chỉ đọc | **12.000 ID / 60.895 ký tự JSON**, trả 2.004 sản phẩm thật qua CLOB, không còn `ORA-01460` | [code-smell-backend.txt](code-smell-backend.txt) |
| Browser UI và ảnh | **12 checks passed**, 21 ảnh thật; `status: passed`, không có browser JS error | [Manifest QA](../report/screenshots/qa-results.json), [danh mục ảnh](../report/screenshots/README.md) |
| Browser lỗi retry/vòng đời | **6 checks passed**; phản hồi lỗi được chèn có kiểm soát, checkout POST forward ra mạng = 0 | [Kết quả regression](../browser-retry-regression-results.json), [phạm vi kiểm tra](../browser-retry-regression.md) |
| Kiểm tra collection tĩnh | JSON body sau thay biến hợp lệ, event JS compile, đủ 38 route patterns | 52 request định nghĩa trong collection, có generator |

Smoke lần đầu có **52 pass, 1 fail** do truy vấn Flashback 5 phút trước trên bảng vừa được tạo:
Oracle trả `ORA-01466`; API trả 400 đúng như thiết kế. Sau khi schema đủ tuổi, chạy lại cùng test
không thay điều kiện assertion: **53 pass, 0 fail**.

Sau khi chụp ảnh có thêm sản phẩm QA hợp lệ của seller1, một lượt kiểm tra lại phát hiện test F1
cũ hardcode `summary.total === 40`, nên báo lỗi dù API trả đúng số sản phẩm hiện có. Đã sửa test
để so sánh `total` và `summary.total` với một câu COUNT độc lập trên Oracle, dùng email chủ shop
đã bind. Vẫn kiểm tra đủ 5 dòng trang đầu, thứ tự bán chạy của mọi dòng và số kết quả lọc bằng
COUNT riêng. Không đổi thành `>= 40`, không chỉ so sánh hai trường API với nhau, không xóa sản
phẩm/đơn chụp ảnh để ép test pass. Lượt cuối với code đã rà soát: **53 pass, 0 fail**; log UTF-8
đính kèm đã được thay bằng lượt này.

12 check mới trong smoke gồm khởi tạo/dọn fixture và các kịch bản F6/F7: hai shop tạo hai đơn,
kiểm tra tiền/kho/voucher/payment, retry idempotent, đổi payload cùng key bị chặn, ownership,
hủy hoàn đúng một lần, seller theo từng bước, hết hàng rollback, tranh món cuối và hai request
cùng UUID. Case rollback đối chiếu số đơn/item/payment, kho và lượt voucher trước/sau lỗi.
Fixture mới của phần này được dọn trong `finally`. Các kiểm tra sẵn có của nhóm và collection
Postman vẫn có dữ liệu demo được giữ lại, đều nằm trong môi trường test biệt lập.

## Backup được bỏ qua có chủ đích

Collection định nghĩa 52 request. Biến `runBackup=false` mặc định làm pre-request script của
`POST /api/admin/storage/backups` gọi `pm.execution.skipRequest()`, do đó **51 request thực sự được
gửi**. Log Newman có dòng `SKIPPED backup`. Endpoint backup của module hiện có dùng tên container
cố định `bkmart-mongo`; chạy nó từ API test có thể tác động container dùng chung, nên không gửi.
GET thống kê/lịch sử/Flashback và chặn buyer xem backup đã được kiểm tra.

Không tuyên bố đã chạy thành công mongodump/Data Pump. Muốn kiểm tra riêng tác vụ backup, xác nhận
đúng container rồi đặt `runBackup=true`; 202 mới là nhận việc, phải xem lịch sử đến SUCCESS/FAILED.

## Benchmark Topic 03

| Mô hình thu gọn | Số lượt đo | Avg (ms) | p95 (ms) |
| --- | ---: | ---: | ---: |
| Oracle autocommit từng DML | 1.000 | 5,98 | 9,79 |
| Oracle một transaction | 1.000 | 4,23 | 7,34 |
| Mongo ghi riêng, majority | 1.000 | 7,06 | 9,87 |
| Mongo `withTransaction`, majority | 1.000 | 5,06 | 7,74 |
| Mongo items tách collection + transaction | 1.000 | 7,17 | 11,03 |
| Mongo items nhúng + transaction | 1.000 | 5,82 | 8,57 |

Setup/reset ngoài vùng đo; dùng connection tái sử dụng và warmup; số liệu không bao gồm HTTP,
đọc giỏ, JWT, voucher và outbox ứng dụng. Một node replica set không phải mô hình HA. Cùng cấu
hình test này, nhóm transaction có thời gian thấp hơn ghi riêng; không suy ra mọi workload đều như vậy.
Hai nhóm cuối giữ transaction ở cả hai bên để tách riêng tác động của cách lưu order_items.
Số liệu là lượt đầy đủ kết thúc `2026-11-13T13:24:47.658Z` trong `run-status.json`; log/CSV cũ
không được trộn vào bảng này.

Recovery sau review đã chạy thành công trong container tạm `node:24-alpine`, cùng source được mount
read-only và cùng hai database QA. Cách chạy này tránh lỗi `EACCES` của TCP Windows; không thay
logic ứng dụng, không mock Oracle/Mongo. Container test tự xóa bằng `--rm`, fixture đã dọn.
Exception ở đúng lệnh cleanup vẫn là lỗi được tiêm có kiểm soát, như mô tả trong script.

## Bằng chứng phục hồi, ảnh và review

Recovery test dùng Oracle/Mongo thật, chỉ giả lập exception ở lệnh xóa giỏ sau COMMIT; không
giả lập transaction. Một connection Oracle độc lập xác nhận đơn và outbox đã commit. Khi cleanup
lỗi, key mới bị chặn; retry key cũ dọn giỏ và không trừ kho lần hai. Thử sửa dòng giỏ trước khi
retry xác nhận revision mới được giữ lại. Fixture được dọn trong `finally`. Đây là lỗi được tiêm
có kiểm soát trong tiến trình test, không phải bằng chứng Mongo server thực sự bị mất kết nối.

21 ảnh UI đã có manifest và kết quả QA thật như bảng trên. Regression retry/vòng đời dùng API
thật cho đăng nhập/giỏ/voucher, nhưng cố ý intercept các POST checkout để kiểm tra phản ứng UI;
không dùng phản hồi chèn đó để chứng minh transaction DB. Kết quả transaction thực nằm trong smoke,
Topic 03 và các bước chụp ảnh checkout/hủy/giao đã đối chiếu với DB.

Thí nghiệm process crash đã kill/restart **chỉ hai container kiểm tra biệt lập**: Oracle marker đã
commit còn, marker chưa commit vắng mặt; Mongo marker majority+j còn. Marker w:1+j:false cũng
sống trong lần thử được ghi nhận, không suy ra nó luôn bền hoặc lần crash nào cũng mất dữ liệu.
Xem [crash log đã lưu](../../topics/03-transaction/results/history/pre-review/durability-crash-log.txt) và
[kết quả sau restart](../../topics/03-transaction/results/history/pre-review/durability-after-restart.txt)
để xác định đúng lượt chạy/thời điểm. Đây là bằng chứng của lượt crash trước vòng benchmark đầy đủ
20:24; vòng mới đã tạo lại fixture thí nghiệm, nên không dùng trạng thái marker hiện tại để thay cho
log crash đã lưu. Không kill container dùng chung hoặc reset volume nghiệp vụ.

PR hiện có: [Duckphuong/BKMart #3](https://github.com/Duckphuong/BKMart/pull/3), nhánh
`tv-3-Transaction`. Đã kiểm tra PR đang mở; tại lúc xác minh chưa có review/review request.
Các thay đổi mới của phiên này chưa được commit/push lên PR. Cần publish thay đổi và có người
review thật mới hoàn tất tiêu chí “PR đã có người review”; không dùng review của agent để thay thế.

## Trạng thái môi trường và cách kiểm tra lại

Đã dừng backend QA cổng 4001, Vite QA và hai container kiểm thử sau khi thu đủ bằng chứng.
Giữ nguyên container/volume và fixture ảnh để có thể khởi động lại, không chạy ngầm khi bàn giao.

Oracle gốc `bkmart-oracle` thoát khi khởi động, trước khi mở cổng 1521; không reset volume đó.
Các kiểm tra dùng Oracle mới `bkmart-verify-oracle` (1522) và Mongo mới `bkmart-verify-mongo`
(27018). Mongo gốc đã được trả về trạng thái dừng ban đầu. Database kiểm thử rỗng tạm tạo trên
Mongo gốc được kiểm tra mọi collection có 0 dòng rồi dọn; không xóa database nghiệp vụ.

Để dùng lại môi trường kiểm thử đã tạo, mở PowerShell tại gốc repo:

```powershell
docker start bkmart-verify-oracle bkmart-verify-mongo
# Chờ healthcheck.sh của Oracle thành công và rs.status() của Mongo có PRIMARY.
$env:ORACLE_CONNECT_STRING = 'localhost:1522/FREEPDB1'
$env:ORACLE_USER = 'bkmart'
$env:ORACLE_PASSWORD = 'bkmart123' # mật khẩu demo của container kiểm thử
$env:MONGO_URI = 'mongodb://localhost:27018/?replicaSet=rs0&directConnection=true'
$env:MONGO_DB = 'bkmart_verify_f5f7'
$env:PORT = '4001'
$env:API_URL = 'http://localhost:4001/api'
npm run db:migrate
npm run dev:backend
```

Trong terminal thứ hai, đặt lại các biến DB/API trên rồi chạy smoke/recovery. Các biến PowerShell
chỉ tồn tại trong terminal hiện tại. Để mở UI test: đặt `$env:API_PROXY_TARGET='http://localhost:4001'`
rồi chạy `npm run dev:frontend -- --port 5174`. Dữ liệu test đã seed và fixture ảnh được giữ để
đối chiếu; không cần seed/reset lần nữa. Cấu hình mặc định của repo vẫn dùng cổng 4000/1521/27017.
