# Topic 03 — Transaction: checkout, rollback, savepoint và durability

## Phạm vi và điều kiện chạy

Các thí nghiệm dùng **riêng** bảng Oracle `EXP_T03_*` và collection MongoDB `exp_t03_*`. Không ghi vào bảng/collection nghiệp vụ `orders`, `products`, `vouchers`, `carts`. Chạy lại toàn bộ sẽ tạo lại dữ liệu thí nghiệm; không chạy hai bản Topic 03 đồng thời trên cùng schema.

Cần Node.js 20+, `npm install`, Oracle và MongoDB replica set đã chạy theo `docker-compose.yml`. Cấu hình kết nối lấy từ `.env` qua `database/seed/config.js`. Không cần tạo/seed dữ liệu nghiệp vụ để chạy Topic 03; tài khoản Oracle chỉ cần quyền tạo bảng trong schema của mình. Không cần SQL*Plus/mongosh trên máy chủ vì riêng Topic 03 chạy qua Node drivers.

```powershell
# Kiểm tra cú pháp SQL của topic và các module Mongo, không kết nối DB:
npm run topic -- 03-transaction --check

# Chạy toàn bộ Oracle + Mongo + benchmark 1.000 checkout cho mỗi trường hợp
# (4 trường hợp transaction cơ bản + 2 trường hợp normalized/embedded Mongo):
npm run topic -- 03-transaction

# Chỉ một DB (vẫn benchmark DB đó):
npm run topic -- 03-transaction --only=oracle
npm run topic -- 03-transaction --only=mongo

# Demo nhanh: giảm số lượt benchmark; không dùng số này để báo cáo 1.000 lượt:
npm run topic -- 03-transaction --runs=10

# Chỉ đo normalized vs embedded, giữ nguyên marker crash và 4 số đo cơ bản:
node topics/03-transaction/bench-embedding.mjs --runs=1000

# Regression test parser/preflight, không kết nối DB:
node --test database/sql-script.test.mjs topics/03-transaction/preflight.test.mjs

# Chạy riêng thí nghiệm (Oracle yêu cầu đã chạy 00_setup hoặc toàn bộ trước đó):
npm run topic -- 03-transaction --only=oracle --file=00
npm run topic -- 03-transaction --only=oracle --file=01
npm run topic -- 03-transaction --only=mongo --file=01

# Xóa đúng allowlist dữ liệu thí nghiệm của Topic 03:
npm run topic -- 03-transaction --cleanup
```

Runner dừng với exit code khác 0 nếu không kết nối được, lỗi SQL, lỗi Mongo hoặc assertion sai. Thư mục `results/` giữ output trước/sau từng thí nghiệm và `run-status.json` có danh sách file đã chạy; `status: passed` mới có nghĩa lần chạy hoàn tất. `--check` chỉ kiểm tra cấu trúc SQL và biên dịch cú pháp CommonJS, không chạy top-level code của script Mongo và không chứng minh hành vi transaction. Option lạ, trùng, `--runs` ngoài 1–100.000 bị từ chối trước khi sửa dữ liệu hoặc ghi đè bằng chứng cũ.

`topics/_tools/run-topic.mjs` vẫn hỗ trợ topic cũ: SQL qua `docker exec sqlplus`, JS qua `mongosh`, SH qua `bash`, các cờ `--only`, `--file`, `--cleanup`, chỉ dẫn `@run-as`/`@container`; log lỗi cũng được giữ lại. Các cờ riêng Topic 03 như `--check`/`--runs` bị từ chối ở topic cũ để tránh hiểu nhầm là kiểm tra nhưng lại chạy script. Riêng module Mongo của Topic 03 là hàm CommonJS dùng Node MongoDB driver, được gọi bởi `run.mjs`; không chạy trực tiếp bằng `mongosh`. Parser thuần [database/sql-script.mjs](../../database/sql-script.mjs) được dùng chung với migration, không import driver hoặc mở kết nối. Nó hỗ trợ tập lệnh đang dùng (SQL, khối PL/SQL kết thúc `/`, `PROMPT`, `SET`, `WHENEVER`, `EXIT`), không phải parser SQL*Plus tổng quát.

## Cơ sở Oracle: ACID, undo/redo và phạm vi rollback

Trong checkout, atomicity bảo đảm mọi shop cùng thành công hoặc cùng rollback; consistency được hỗ trợ bởi PK/FK/CHECK và điều kiện tồn kho; isolation dựa trên transaction cùng khóa dòng; durability dùng redo và commit chờ ghi bền vững. Undo giữ thông tin cần để rollback và cung cấp phiên bản đọc nhất quán. Redo hỗ trợ khôi phục thay đổi sau crash; nó không thay thế backup khi mất storage. [Oracle Transactions](https://docs.oracle.com/en/database/oracle/oracle-database/26/cncpt/transactions.html).

**Statement-level rollback**: một DML lỗi thường bị Oracle hoàn tác ở phạm vi câu lệnh đó; những DML đã thành công trước đó trong transaction vẫn có thể đang chờ. Service phải gọi rollback toàn transaction khi checkout lỗi. Một câu lệnh chạy thành công cũng chưa có nghĩa transaction đã commit. DDL có implicit commit, nên migration/setup tách khỏi luồng checkout. [Oracle Transactions](https://docs.oracle.com/en/database/oracle/oracle-database/26/cncpt/transactions.html).

**Autonomous transaction** dùng `PRAGMA AUTONOMOUS_TRANSACTION` cho routine độc lập, ví dụ ghi nhật ký lỗi vẫn còn khi transaction chính rollback. Routine cần kết thúc phần việc bằng commit/rollback riêng và có thể deadlock nếu truy cập tài nguyên đang bị transaction chính giữ. Đơn hàng, kho, payment và voucher vẫn nằm trong transaction nghiệp vụ chính để bảo đảm atomicity; topic này trình bày autonomous ở mức lý thuyết, không cài thêm procedure vào schema ứng dụng. [Oracle Autonomous Transactions](https://docs.oracle.com/en/database/oracle/oracle-database/26/lnpls/autonomous-transactions.html).

## 1. Checkout lỗi giữa chừng: có/không transaction

Oracle: `oracle/01_checkout_atomicity.sql`. MongoDB: `mongo/01_with_transaction.js`.

Giỏ mô phỏng có sản phẩm A tồn 10 và B tồn 0. Thứ tự xử lý: tạo đơn → trừ A → ghi dòng A → trừ B → ghi payment. B gây lỗi cố định `OUT_OF_STOCK`. Bản sai commit từng giai đoạn; bản đúng commit một lần ở cuối, rollback khi có lỗi.

| Quan sát sau lỗi | Oracle commit từng giai đoạn | Oracle một transaction | Mongo ghi riêng lẻ | Mongo `withTransaction` |
|---|---:|---:|---:|---:|
| Số đơn còn lại | 1 | 0 | 1 | 0 |
| Dòng order_items | 1 | 0 | 1 item nhúng trong đơn còn sót | Không có đơn |
| Số payment | 0 | 0 | 0 | 0 |
| Tồn A | 9 | 10 | 9 | 10 |
| Tồn B | 0 | 0 | 0 | 0 |

Kết quả bảng trên đã được assertion và lần chạy thật ngày **13/11/2026** xác nhận trên hai container kiểm thử riêng. Output thực tế lưu ở [Oracle trước/sau](results/oracle-01_checkout_atomicity.txt) và [Mongo trước/sau](results/mongo-01_with_transaction.txt); có nhãn `BEFORE`, `AFTER WITHOUT TRANSACTION`, `AFTER WITH TRANSACTION` để chụp ảnh báo cáo.

Trừ kho dùng điều kiện trong chính câu UPDATE, rồi kiểm tra số dòng bị đổi; không dựa vào lần SELECT trước đó:

```sql
UPDATE exp_t03_products
SET stock = stock - 1
WHERE product_id = 2 AND stock >= 1;
-- SQL%ROWCOUNT = 0 => báo đúng sản phẩm hết hàng, rollback toàn bộ checkout.
```

Mongo dùng filter tương ứng `{ _id: 2, stock: { $gte: 1 } }` cùng `$inc`. Mọi thao tác trong callback `withTransaction` đều truyền `{ session }`; `readConcern: snapshot` và `writeConcern: majority` đặt ở cấp transaction. Callback có thể được driver retry, nên không gửi email, charge tiền hoặc thực hiện tác dụng phụ bên ngoài Mongo trong đó.

## 2. SAVEPOINT: voucher lỗi vẫn giữ đơn đầy đủ giá

`oracle/02_savepoint.sql` tạo đơn và giữ kho, đánh dấu `SAVEPOINT before_optional_voucher`, rồi thử voucher đã hết lượt. Lỗi nghiệp vụ voucher được bắt riêng; `ROLLBACK TO before_optional_voucher` khôi phục tổng tiền và voucher_id, giữ phần đặt hàng trước savepoint. Payment được tạo theo giá gốc rồi commit.

Assertion xác nhận đơn `201` tồn tại, tổng tiền/payment bằng `100000`, voucher_id NULL. Lỗi bất ngờ vẫn rollback toàn bộ và được ném ra. Không bắt tất cả lỗi rồi coi checkout thành công.

Chính sách bỏ qua voucher ở đây chỉ để minh họa SAVEPOINT. API checkout thật có thể chọn từ chối voucher không hợp lệ để người mua xác nhận lại giá; không tự giảm quyền lợi người mua một cách im lặng. DDL không đặt trong transaction checkout vì Oracle có implicit commit với DDL.

## 3. Mongo embedding: khi nào không cần multi-document transaction?

`mongo/02_embedding.js` lưu `items` và `payment` trong một document order. `insertOne` ghi toàn bộ aggregate nguyên tử, cập nhật các trường của cùng document cũng nguyên tử. Tránh tình huống order có header nhưng thiếu các dòng hàng do ghi ở collection khác.

Embedding **không** làm việc trừ tồn ở document sản phẩm khác trở thành nguyên tử, không giải quyết voucher khác document, và không tạo transaction chung Oracle–Mongo. Nếu dữ liệu được tách ra nhiều document để kiểm soát tồn kho chung, vẫn cần transaction hoặc giao thức reservation/bù trừ phù hợp. Danh sách items phải có giới hạn hợp lý và document vẫn chịu giới hạn kích thước BSON.

## 4. Durability: kiểm tra sau `docker kill` (tự chọn, có gián đoạn)

Lệnh mặc định **không kill/restart DB** vì container được ứng dụng và thành viên khác dùng chung. Chỉ thực hiện bước dưới khi đã dành một cửa sổ demo riêng và dừng các tác vụ ghi. Giữ nguyên named volumes; không dùng `down -v`.

1. Chạy trọn topic hoặc chạy `--file=03` sau khi setup đã có. Oracle lưu `COMMITTED_BEFORE_KILL` bằng `COMMIT WRITE IMMEDIATE WAIT`. Mongo lưu hai marker `W1_BEFORE_KILL` (`w:1, j:false`) và `MAJORITY_BEFORE_KILL` (`w:majority, j:true`). Chụp output và sao lưu các file kết quả trước khi kill.
2. Để kiểm tra cả dữ liệu chưa commit, mở terminal riêng chạy helper và giữ nó chạy. Helper ghi đúng một marker thí nghiệm, giữ transaction mở, tự quan sát mất kết nối sau kill; **không tự kill container**. Nó timeout và rollback sau 3 phút nếu không có crash.

   ```powershell
   node topics/03-transaction/hold-uncommitted.mjs
   # Đợi dòng READY trước bước kill. Dùng cùng .env hoặc biến môi trường như lần chạy topic.
   ```

   Hoặc mở một phiên SQL*Plus riêng trong container, chạy câu dưới và **giữ phiên mở, không COMMIT/EXIT**:

   ```sql
   INSERT INTO exp_t03_durability(marker) VALUES ('UNCOMMITTED_BEFORE_KILL');
   ```

3. Trong terminal khác, chủ động chạy:

   ```powershell
   docker kill bkmart-oracle bkmart-mongo
   docker start bkmart-oracle bkmart-mongo
   docker compose ps
   # Chờ cả hai healthy trước bước kế tiếp.
   ```

4. Chạy verifier chỉ đọc, **không chạy lại toàn topic/setup trước khi xác minh**:

   ```powershell
   node topics/03-transaction/verify-durability.mjs
   # Hoặc --only=oracle / --only=mongo nếu chỉ kill một DB.
   ```

Verifier yêu cầu marker Oracle đã commit và Mongo majority+j còn tồn tại; Oracle marker chưa commit phải vắng mặt. Nó ghi quan sát w:1 một cách trung thực, không khẳng định lần crash nào cũng làm mất dữ liệu. Kết quả lưu `results/durability-after-restart.txt`, helper giữ bằng chứng trước crash trong `results/oracle-uncommitted-session.txt`. Việc hàng chưa commit vắng mặt chỉ là minh họa recovery nếu bước 2 thực sự được thực hiện; nếu bỏ qua bước 2 thì chỉ kiểm tra được sự vắng mặt.

| Write concern | Khi được xác nhận | Giới hạn trong cấu hình repo |
|---|---|---|
| `{w:1, j:false}` | Primary nhận thao tác; không yêu cầu chờ flush journal của thao tác đó | Có thể đã được flush trước crash nên vẫn sống; không được suy ra mất dữ liệu tất định |
| `{w:'majority', j:true}` | Đạt số acknowledgment đa số và yêu cầu journaling | Replica set repo chỉ có **1 node**, majority = 1; không chứng minh replication, failover hoặc chịu mất ổ đĩa |

Muốn minh họa rollback khi primary bị thay thế cần replica set nhiều node và kịch bản election được kiểm soát. Không lấy chênh lệch tốc độ của replica set 1 node để kết luận về cụm nhiều node. Docker kill kiểm tra process crash với volume còn nguyên, không kiểm tra mất volume/ổ đĩa hay backup.

### Kết quả crash thực tế ngày 13/11/2026

Sau khi smoke và browser QA kết thúc, đã chạy đúng `docker kill bkmart-verify-oracle bkmart-verify-mongo`, rồi `docker start` trên **hai container kiểm thử đó**. Trước kill, `docker inspect` xác nhận Oracle chỉ expose localhost:1522 và Mongo localhost:27018; không kill các container ứng dụng `bkmart-oracle`/`bkmart-mongo`. Không chạy setup/reset hoặc xóa container giữa trước và sau crash. Oracle kiểm thử lưu dữ liệu ở writable layer của cùng container; Mongo dùng anonymous volumes. Cả hai được giữ nguyên để kiểm tra process recovery, không đại diện cho mất storage.

Helper đã giữ marker Oracle chưa commit từ **20:07:50 giờ Việt Nam**, quan sát mất kết nối `NJS-500` lúc **20:08:52**. Sau restart, log Oracle xác nhận `FREEPDB1 opened read write`; Mongo trở lại primary. Hai container kiểm thử không cài Docker healthcheck, vì vậy kiểm tra sẵn sàng bằng log và kết nối driver thành công, không ghi nhận giả trạng thái `healthy`.

| Dữ liệu sau restart | Quan sát thực tế | Kết luận được phép |
|---|---|---|
| Oracle `COMMITTED_BEFORE_KILL` | Còn nguyên marker và thời điểm tạo trước kill | Commit đã survive process crash trên storage được giữ |
| Oracle `UNCOMMITTED_BEFORE_KILL` | COUNT = 0 | Transaction đang mở lúc kill đã được recovery rollback |
| Mongo `MAJORITY_BEFORE_KILL` | Còn marker `{w:'majority',j:true}` | Write đã survive process crash trong replica set 1 node |
| Mongo `W1_BEFORE_KILL` | **Cũng còn** marker `{w:1,j:false}` | Write này đã kịp tồn tại bền vững trước crash; không được kết luận w:1 luôn an toàn hoặc luôn mất |

Bằng chứng thật được lưu cố định trong lịch sử: [lệnh kill/start và đúng tên/port](results/history/pre-review/durability-crash-log.txt), [phiên Oracle giữ transaction mở](results/history/pre-review/oracle-uncommitted-session.txt), [kết quả verifier sau restart](results/history/pre-review/durability-after-restart.txt). Verifier exit code 0; không có benchmark nào bị chạy lại/ghi đè trong bước crash. Thời gian giữa ghi marker và kill khá dài nên không thiết kế để ép mất w:1; mục đích là báo cáo đúng quan sát và giới hạn.

Crash và lần đọc xác minh này diễn ra **trước** lần chạy toàn bộ cuối cùng lúc 20:24. Trước lần chạy cuối, mọi file kết quả cũ đã được **copy** vào `results/history/pre-review/`; sau đó setup tạo lại fixture và marker thí nghiệm. Các marker hiện tại không được dùng để suy ra kết quả crash trước đó. Không thực hiện lần kill thứ hai; bằng chứng crash là bộ trước/sau đã lưu lịch sử.

## 5. Benchmark 1.000 checkout

`bench.mjs` dùng `runBench` và `writeCsv` của TV2, không sao chép công thức thống kê. Mỗi trường hợp có 1 warmup bị loại, **1.000 checkout đo thực** mặc định, ghi avg/p50/p95/min/max. Mỗi lượt tạo header + item + payment và trừ một sản phẩm; mọi lượt đều thành công. Oracle so sánh 4 DML `autoCommit:true` với 4 DML + 1 commit; Mongo so sánh 3 document writes độc lập với cùng 3 thao tác trong `withTransaction`, cả hai đặt `w:'majority'`.

Setup/reset nằm ngoài vùng đo, connection được tái sử dụng, số dòng và tồn kho được assertion sau mỗi nhóm. Callback Mongo retry dùng cùng ID để an toàn khi callback được chạy lại. Benchmark không bao gồm HTTP, JWT, đọc giỏ Mongo, voucher và outbox của ứng dụng; đây là chi phí nhóm thao tác DB trong mô hình thu gọn, không phải throughput của endpoint checkout hoàn chỉnh.

CSV thực tế được ghi vào `results/checkout-bench.csv`, JSON vào `results/benchmark-summary.json`. Không có số đo hợp lệ khi lệnh chưa chạy đến cuối; đối chiếu cả `results/run-status.json`, vì CSV có thể là kết quả của lần chạy cũ.

| Trường hợp | Số lượt đo thực | avg / p95 (ms) | Điều kiện đúng dữ liệu |
|---|---:|---|---|
| Oracle autocommit từng DML | 1.000 | 5,98 / 9,79 | Chỉ đúng nếu không có lỗi giữa chừng |
| Oracle transaction | 1.000 | 4,23 / 7,34 | Toàn bộ các thay đổi cùng commit/rollback |
| Mongo ghi tách biệt, majority | 1.000 | 7,06 / 9,87 | Không có atomicity giữa các document |
| Mongo `withTransaction`, majority | 1.000 | 5,06 / 7,74 | Các document cùng commit/abort |

Số đo **mới nhất** từ lần chạy mặc định đầy đủ ngày **13/11/2026, 20:24:11–20:24:47 giờ Việt Nam**; Oracle Free và MongoDB 7 replica set 1 node trong hai container riêng `bkmart-verify-oracle` (port 1522), `bkmart-verify-mongo` (port 27018). Đây là số đo phát triển trên máy dùng chung, không phải benchmark máy được dành riêng. [CSV mới nhất](results/checkout-bench.csv), [JSON thống kê](results/benchmark-summary.json), [trạng thái đầy đủ 6 mode](results/run-status.json).

Trong lần đo cuối, avg của Oracle transaction thấp hơn khoảng **29,3%**, Mongo transaction thấp hơn khoảng **28,3%** so với ghi tách biệt tương ứng. Gom các thao tác giảm số acknowledgment/commit phải chờ trong mô hình này; không suy ra transaction luôn nhanh hơn cho mọi tải hoặc cấu hình.

Transaction không nhất thiết chậm hơn trong mọi tình huống: Oracle có thể giảm số lần chờ commit/redo khi gom nhiều DML; Mongo có thêm metadata/coordination nhưng chi phí acknowledgment khác nhau theo cụm. Chỉ kết luận về tốc độ sau khi có số đo cùng máy, cấu hình, số lượt và dữ liệu. Tính đúng đắn của checkout là yêu cầu bắt buộc, không đánh đổi lấy autocommit từng bước.

### So sánh riêng normalized order_items với items nhúng

[bench-embedding.mjs](bench-embedding.mjs) so sánh đúng cùng một giao dịch: mua 2 sản phẩm, tổng 3 đơn vị hàng, tạo order + payment và trừ 2 document tồn kho. Cả hai mode đều dùng `withTransaction`, `readConcern: snapshot`, `writeConcern: {w:'majority',j:true}`. Khác biệt duy nhất là 2 snapshot item được ghi vào collection riêng hay nhúng trong order. Warmup/setup/reset nằm ngoài số đo; sau mỗi mode kiểm tra 1.001 đơn/payment, 2.002 snapshot items và tồn kho 9/18 (gồm một warmup).

| Mô hình items | Số lượt đo | avg / p95 (ms) |
|---|---:|---|
| Collection items riêng + transaction | 1.000 | 7,17 / 11,03 |
| Items nhúng trong order + transaction | 1.000 | 5,82 / 8,57 |

Số đo mới nhất được chạy trong cùng lệnh mặc định đầy đủ ngày **13/11/2026**, trên cùng Mongo kiểm thử; [CSV](results/checkout-embedding-bench.csv), [JSON thống kê](results/embedding-bench-summary.json), [trạng thái phần embedding](results/embedding-run-status.json). Avg nhúng thấp hơn khoảng **18,8%** trong lần đo cuối. Kết quả phù hợp với việc giảm thao tác ghi item riêng, nhưng không được suy ra rằng trừ kho ở document khác trở thành atomic mà không cần transaction.

Lệnh mặc định mới nhất đã **pass toàn bộ 7 script DB và 6 nhóm × 1.000 checkout**, gồm 4 mode cơ bản và 2 mode embedding; `run-status.json` có cả `benchmark:1000` và `embedding-benchmark:1000`. Phần embedding không so trực tiếp với base benchmark vì số sản phẩm và số item khác nhau.

Số đo lịch sử được giữ nguyên để đối chiếu: [4 mode đầu](results/history/pre-review/checkout-bench.csv) có avg/p95 Oracle autocommit 5,29/6,63; Oracle transaction 4,13/4,69; Mongo ghi riêng 8,16/10,05; Mongo transaction 6,36/8,20 ms. [Lần đo embedding riêng trước review](results/history/pre-review/checkout-embedding-bench.csv) có normalized 7,63/11,09 và embedded 5,86/8,58 ms. [Trạng thái cũ](results/history/pre-review/run-status.json) và [embedding cũ](results/history/pre-review/embedding-run-status.json) xác nhận nguồn của các số lịch sử; các bảng chính ở trên dùng lần chạy cuối.

## 6. Checklist bằng chứng để đưa vào báo cáo

| Ảnh/bằng chứng cần thu | Nguồn | Trạng thái hiện tại |
|---|---|---|
| Oracle trước / sau lỗi không TX / sau rollback | Output `01_checkout_atomicity.sql` hoặc file result | Đã chạy thật, assertion pass; có ảnh trình xem log số 21 |
| SAVEPOINT giữ đơn, bỏ voucher lỗi | Output `02_savepoint.sql` | Đã chạy thật, assertion pass |
| Mongo abort/embedding | Output Mongo `01` và `02` | Đã chạy thật, assertion pass |
| Durability trước/sau kill | `results/history/pre-review/` | Đã kill/start đúng hai container kiểm thử; committed còn, uncommitted mất, majority và w:1 đều còn; bằng chứng được archive trước setup cuối |
| Bảng hiệu năng 1.000 lượt | `checkout-bench.csv` + `run-status.json` | Lần mặc định cuối pass, gồm 4 nhóm cơ bản |
| Normalized vs embedded items | `checkout-embedding-bench.csv` + `embedding-run-status.json` | Cùng lần mặc định cuối pass thêm 2 nhóm embedding, tổng cộng 6 nhóm |

Kiểm tra hiện tại: tất cả source JS/MJS qua `node --check`; `npm run topic -- 03-transaction --check` và `--cleanup --check` qua. Lệnh đầy đủ **đã pass sau review** với kết nối tới hai container kiểm thử riêng nêu trên; toàn bộ assertion và **sáu nhóm benchmark** hoàn tất. Lần thử đầu phát hiện constraint nhiều cột đặt ở cấp cột (`ORA-02438`); đã sửa thành table-level CHECK và chạy lại đầy đủ thành công. Một lần thử cuối cũng bị từ chối vì gõ sai URI Mongo (`repset`); đã sửa URI và chạy lại trọn lệnh thành công. Crash/restart và read-only verifier đã pass **trước lần setup cuối**, có bộ log lưu lịch sử như trên.

Rà soát code đã bổ sung preflight không tác dụng phụ, parser dùng chung và cleanup cả hai connection khi có lỗi đóng một DB. **10 regression tests Native Node đã pass** cho parser/migration, option sai/option lạ, không ghi đè kết quả trước và chế độ check không cần DB.

Ảnh [21-topic03-atomicity.png](../../docs/report/screenshots/21-topic03-atomicity.png) đã có, được chụp từ [trình xem HTML chứa log thật](../../docs/report/screenshots/21-topic03-atomicity.html); đây là ảnh trình xem log, không phải ảnh terminal. [Manifest ảnh](../../docs/report/screenshots/README.md) ghi thời điểm và nguồn. Ảnh được xuất từ lần chạy trước review; [log Oracle](results/history/pre-review/oracle-01_checkout_atomicity.txt) và [log Mongo](results/history/pre-review/mongo-01_with_transaction.txt) tương ứng được lưu lịch sử. Kết quả atomicity của lần chạy cuối vẫn khớp các trạng thái trước/sau trong ảnh.

## Kết luận và liên hệ ứng dụng

Một checkout nhiều shop cần một transaction Oracle cho tất cả đơn, chi tiết, tồn kho, payment và voucher. Chia transaction theo shop sẽ không đáp ứng yêu cầu một sản phẩm hết hàng thì không có đơn nào được tạo. Hủy đơn cũng cần giữ khóa đơn và hoàn kho/voucher trong cùng transaction để không hoàn hai lần.

Mongo giỏ hàng một document/người có thể dùng các cập nhật nguyên tử `$push`, `$pull`, `$set` + `arrayFilters`. Khi Oracle commit rồi mới xóa giỏ Mongo, không có ACID chung cho hai DB: cần khóa idempotency và một bản ghi công việc bền vững/outbox để retry dọn giỏ sau lỗi. Không rollback một đơn đã commit chỉ vì bước dọn giỏ Mongo thất bại.

Tài liệu chính thức: [Oracle Transactions](https://docs.oracle.com/en/database/oracle/oracle-database/26/cncpt/transactions.html), [Oracle transaction control in PL/SQL](https://docs.oracle.com/en/database/oracle/oracle-database/26/lnpls/transaction-processing-and-control.html), [MongoDB atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/), [MongoDB transactions](https://www.mongodb.com/docs/manual/core/transactions/), [MongoDB write concern](https://www.mongodb.com/docs/manual/reference/write-concern/).
