# 3.6 Data backup & recovery — Oracle vs MongoDB (topic bonus)

> Người phụ trách: TV1. Đây là bản nháp mục 3.6 của báo cáo. Mọi con số dưới đây lấy từ `results/`.
> Chạy lại: `npm run topic -- 06-backup-recovery`. Có thể chạy riêng một kịch bản: `--file=01_flashback`, `--only=mongo`.
> File backup sinh ra ở `backups/oracle` và `backups/mongo` trên máy host (đã nằm trong `.gitignore`).
>
> ⚠️ `03_rman_pitr.sh` đưa **cả PDB** về thời điểm trước sự cố, nên mọi thay đổi sau thời điểm đó đều mất.
> Lần chạy đầu tiên script phải khởi động lại Oracle để bật ARCHIVELOG (backend mất kết nối khoảng 1 phút rồi tự nối lại).

## 1. Lý thuyết

### 1.1 Khái niệm chung

| Khái niệm | Ý nghĩa |
|---|---|
| Backup **logic** | Xuất *nội dung* (dòng/document + định nghĩa schema) ra file. Mang sang máy/phiên bản khác được, nhưng chỉ khôi phục về đúng thời điểm backup |
| Backup **vật lý** | Sao chép *file dữ liệu* của DBMS. Nhanh với dữ liệu lớn, kết hợp với log thì khôi phục được tới thời điểm bất kỳ |
| **Log giao dịch** | Ghi lại mọi thay đổi (Oracle: redo/archive log; MongoDB: journal + oplog). Là nền tảng của khôi phục sau sự cố và PITR |
| **PITR** (Point-in-Time Recovery) | Khôi phục bản backup rồi *phát lại log* tới đúng thời điểm ngay trước sự cố |
| RPO / RTO | Lượng dữ liệu chấp nhận mất / thời gian chấp nhận ngừng dịch vụ |
| Lỗi người dùng | Xóa nhầm, sửa nhầm: loại sự cố hay gặp nhất, và hạ tầng nhân bản (replica) **không cứu được** vì lệnh sai cũng được nhân bản theo |

### 1.2 Oracle

| Cơ chế | Loại | Dựa trên | Dùng khi |
|---|---|---|---|
| Flashback Query / Version Query | Xem lại quá khứ | UNDO | Xem dữ liệu tại 1 thời điểm, tìm ra ai/lệnh nào đã sửa |
| Flashback Table | Quay ngược bảng | UNDO | Xóa/sửa nhầm trong vòng `undo_retention` (mặc định 900 giây) |
| Flashback Drop | Thùng rác | Recycle bin | `DROP TABLE` nhầm (không có `PURGE`) |
| Flashback Database | Quay ngược cả DB | Flashback log | Cần bật FLASHBACK ON + FRA |
| Data Pump (`expdp`/`impdp`) | Logic | — | Sao lưu schema, chuyển dữ liệu, khôi phục 1 bảng |
| RMAN | Vật lý | Datafile + archive log | Backup chính thức của Oracle, hỗ trợ incremental, nén, kiểm tra block hỏng, PITR tới SCN |

ARCHIVELOG mode: redo log đầy thì được sao ra *archive log* thay vì bị ghi đè. Đây là điều kiện để backup online và để PITR.

### 1.3 MongoDB

| Cơ chế | Loại | Dùng khi |
|---|---|---|
| `mongodump` / `mongorestore` | Logic (BSON) | Database nhỏ/vừa, chuyển dữ liệu, khôi phục 1 collection |
| Snapshot file system / volume | Vật lý | Database lớn, cần dừng ghi hoặc snapshot đồng thời cả journal |
| **Oplog** (`local.oplog.rs`) | Log thao tác của replica set (capped collection) | PITR: `mongodump --oplog` + `mongorestore --oplogReplay --oplogLimit` |
| Replica set | Sẵn sàng cao (HA), **không phải backup** | Node chết thì node khác lên thay; lệnh xóa nhầm vẫn bị nhân bản |
| MongoDB Atlas / Ops Manager | Backup liên tục có PITR | Dịch vụ trả phí (không dùng trong BTL) |

MongoDB không có tính năng kiểu Flashback: muốn "quay lại" thì luôn phải đi qua backup + oplog.

## 2. Môi trường

Như mục 3.1: Oracle AI Database 26ai Free (23.26), MongoDB 7.0.45 replica set 1 node, Docker Desktop trên Windows 11.
Thư mục backup là **bind mount sang ổ D: của Windows**. I/O qua lớp này chậm, nên thời gian ghi file backup lớn hơn so với chạy trên Linux thật.
Dữ liệu là bộ seed của BKMart: 5.000 đơn, 7.640 dòng chi tiết đơn, 2.000 sản phẩm, khoảng 3.500 review.

## 3. Kịch bản và kết quả

### KB1. Oracle Flashback: admin xóa nhầm đơn hàng tháng này

Script: [oracle/01_flashback.sql](oracle/01_flashback.sql)

| Bước | orders | order_items | payments |
|---|---|---|---|
| Trước sự cố (793 đơn tháng này) | 5.000 | 7.640 | 5.000 |
| `DELETE FROM orders WHERE created_at >= TRUNC(SYSDATE,'MM'); COMMIT;` | 4.207 | 6.419 | 4.207 |
| `FLASHBACK TABLE orders, order_items, payments TO SCN 4386255` (**1,7 giây**) | 5.000 | 7.640 | 5.000 |

- `ON DELETE CASCADE` khiến chi tiết đơn và thanh toán mất theo. Flashback Table quay ngược **cả 3 bảng trong 1 lệnh**, nên ràng buộc khóa ngoại vẫn đúng.
- Trước khi sửa, có thể *xem* dữ liệu cũ bằng `SELECT … AS OF SCN`, và tìm thủ phạm bằng `VERSIONS BETWEEN SCN … AND MAXVALUE`
  (đơn #9 có 1 phiên bản với `VERSIONS_OPERATION = 'D'` tại SCN 4386265).
- Flashback Drop lấy lại được bảng đã `DROP` từ thùng rác (`BIN$Xibhcqi…`). Với `DROP … PURGE` thì không được.
- Giới hạn: chỉ quay lại được trong phạm vi UNDO còn giữ (`undo_retention` = 900 giây), và bảng phải `ENABLE ROW MOVEMENT`.

### KB2. Oracle Data Pump: backup logic schema BKMART

Script: [oracle/02_datapump.sh](oracle/02_datapump.sh)

| Thao tác | Kết quả |
|---|---|
| `expdp` schema BKMART (bỏ bảng thí nghiệm `EXP_*`) | 47,8 giây, file `.dmp` **2,8MB** |
| `impdp … remap_schema=BKMART:BKMART_RESTORE` | 37,4 giây, *successfully completed* |
| Đối chiếu | Cả 5 bảng chính khớp 100% số dòng; khôi phục cả 124 constraint, 28 index, 2 trigger |

Phần lớn thời gian là chi phí cố định của Data Pump: tạo job master + worker, xuất metadata của từng loại object,
cộng thêm I/O chậm qua bind mount. Với vài MB dữ liệu thì phần chi phí này chiếm gần hết.
Data Pump khôi phục được từng bảng (`tables=`), đổi schema (`remap_schema`), đổi tablespace, nhưng chỉ về đúng thời điểm export.

### KB3. Oracle RMAN + PITR: `DROP TABLE payments PURGE`

Script: [oracle/03_rman_pitr.sh](oracle/03_rman_pitr.sh)

| Bước | Kết quả |
|---|---|
| Bật ARCHIVELOG + Fast Recovery Area 10GB (`SHUTDOWN` / `STARTUP MOUNT` / `ALTER DATABASE ARCHIVELOG`) | `LOG_MODE = ARCHIVELOG` |
| `BACKUP AS COMPRESSED BACKUPSET DATABASE PLUS ARCHIVELOG` (cả CDB: root, seed, FREEPDB1) | 65,5 giây, 6 backup set, FRA **667MB** |
| Sau backup: `UPDATE products SET stock = stock + 7 WHERE product_id = 1` (thao tác hợp lệ) | stock = 414 |
| Ghi lại SCN 4404827, rồi **`DROP TABLE payments PURGE`** | Bảng mất, thùng rác trống: Flashback **bó tay** |
| `RESTORE` + `RECOVER PLUGGABLE DATABASE FREEPDB1 UNTIL SCN 4404827`, rồi `OPEN RESETLOGS` | **39,2 giây** |
| Kiểm tra | `payments` = **5.000/5.000** dòng; stock = **414** (thao tác sau backup vẫn còn) |

RMAN khôi phục datafile của PDB từ backup, rồi áp archive log và redo log tới SCN ngay trước lệnh DROP.
Nhờ kiến trúc multitenant, chỉ PDB `FREEPDB1` bị đóng; CDB và các PDB khác vẫn chạy.

### KB4. MongoDB mongodump / mongorestore: backup logic database bkmart

Script: [mongo/01_mongodump.sh](mongo/01_mongodump.sh)

| Thao tác | Kết quả |
|---|---|
| `mongodump --db=bkmart --gzip --archive` | **1,3 giây**, 348KB (dữ liệu BSON gốc 3,0MB) |
| `mongodump --out` (không nén) | 31 ms, mỗi collection = 1 file `.bson` + `.metadata.json` (chứa index và `$jsonSchema` validator) |
| `mongorestore --nsFrom='bkmart.*' --nsTo='bkmart_restore.*'` | 462 ms |
| Đối chiếu | 4/4 collection khớp số document, khôi phục cả index và validator |

### KB5. MongoDB PITR bằng oplog: xóa nhầm toàn bộ review

Script: [mongo/02_pitr_oplog.sh](mongo/02_pitr_oplog.sh)

| Bước | reviews |
|---|---|
| B1. `mongodump --oplog --gzip` toàn instance tại T0 (2,9 giây, 23MB) | 3.503 |
| B2. Sau backup có 50 review mới hợp lệ | 3.553 |
| B3. **Sự cố**: `db.reviews.deleteMany({})` | 0 |
| B4. Tìm trong oplog: lệnh xóa đầu tiên là entry `op: "c"` dạng `applyOps` (MongoDB 7 gom nhiều lệnh delete vào 1 entry) tại `ts = 1792367024:1` | |
| B5. Trích 406 entry oplog sau T0 | |
| B6. `mongorestore --nsInclude=bkmart.reviews --drop` từ bản B1 | 3.503 (mất 50 review mới) |
| B7. `mongorestore --oplogReplay --oplogLimit=1792367024:1` (B6 + B7 mất 1,1 giây) | **3.553**: đủ 50/50 review mới, lệnh xóa không bị phát lại |

Lưu ý: oplog là capped collection (dung lượng giới hạn), nên chỉ PITR được nếu oplog còn giữ từ thời điểm backup tới lúc sự cố.
Muốn PITR dài ngày thì phải định kỳ sao lưu oplog ra ngoài.
`--oplog` chỉ dùng được khi dump **toàn instance**, không dùng được với `--db`.

## 4. So sánh

| Tiêu chí | Oracle | MongoDB |
|---|---|---|
| Sửa lỗi người dùng ngay, không cần backup | **Có**: Flashback Query/Table/Drop (1,7 giây, quay nhiều bảng cùng lúc) | Không có, phải đi qua backup + oplog |
| Backup logic | Data Pump: mạnh (remap schema/tablespace, lọc object), nhưng khởi động nặng (~48 giây với 2,8MB) | mongodump: đơn giản, nhanh (1,3 giây), nén gzip tốt (3,0MB → 348KB) |
| Backup vật lý | **RMAN**: online, nén, incremental, kiểm tra block hỏng, quản lý retention | Không có công cụ riêng (bản Community): dùng snapshot volume hoặc dịch vụ trả phí |
| PITR | RMAN + archive log, theo SCN/thời gian, cho từng PDB | mongodump `--oplog` + `--oplogReplay --oplogLimit`, phải tự tìm timestamp trong oplog |
| Độ phức tạp khi vận hành | Cao (ARCHIVELOG, FRA, RMAN catalog), nhưng tự động hóa tốt | Thấp với dữ liệu nhỏ; PITR làm tay khá dễ sai |
| Khôi phục 1 bảng/collection | Flashback Table, Data Pump `tables=`, RMAN `RECOVER TABLE` (bản Enterprise) | `mongorestore --nsInclude` |

## 5. Kết luận cho BKMart

- Dữ liệu **tiền và đơn hàng** (Oracle) là phần không được phép mất. Oracle cho nhiều lớp bảo vệ:
  Flashback để sửa nhanh lỗi thao tác, RMAN + archive log để khôi phục tới từng SCN, Data Pump để sao lưu logic hằng ngày và chuyển môi trường.
- Dữ liệu ở MongoDB (mô tả sản phẩm, review, giỏ hàng, log) mất một phần thì ảnh hưởng ít hơn. `mongodump` hằng ngày, cộng với
  replica set nhiều node và sao lưu oplog định kỳ, là đủ. Review và giỏ hàng có thể khôi phục bằng oplog như KB5.
- Đề xuất lịch: RMAN full hằng tuần + incremental hằng ngày + archive log liên tục; Data Pump schema BKMART hằng đêm;
  `mongodump` hằng đêm + sao lưu oplog mỗi giờ. **Định kỳ thử khôi phục** (như các script trong thư mục này), vì một bản backup chưa từng thử khôi phục thì chưa chắc dùng được.
- Trong ứng dụng: trang **Admin → Lưu trữ & sao lưu** cho phép tạo bản sao lưu Data Pump / mongodump bằng 1 nút bấm,
  xem lịch sử các lần sao lưu, xem dung lượng lưu trữ thật của từng bảng/collection, và đếm số dòng của một bảng tại N phút trước (Flashback Query).

## Tài liệu tham khảo

1. Oracle, *Database Backup and Recovery User's Guide 23ai*: "Performing Flashback and Database Point-in-Time Recovery", "Backing Up the Database", "Configuring the Fast Recovery Area".
2. Oracle, *Database Utilities 23ai*: "Data Pump Export", "Data Pump Import".
3. Oracle, *Database Development Guide*: "Using Oracle Flashback Technology".
4. MongoDB, *Manual 7.0*: "Backup and Restore with MongoDB Tools", "mongodump", "mongorestore (--oplogReplay, --oplogLimit)", "Replica Set Oplog".
