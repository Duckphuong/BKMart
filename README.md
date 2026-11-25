# BKMart — Sàn TMĐT trên Oracle + MongoDB

BTL môn Hệ Quản trị Cơ sở Dữ liệu (HK261, lớp L01). BKMart là sàn thương mại điện tử kiểu Shopee
với 3 vai trò: người mua, người bán (shop) và admin. Dữ liệu được lưu theo mô hình **polyglot**:

| DBMS | Dữ liệu |
|------|---------|
| Oracle Free 23ai (image hiện tại báo tên "26ai Free", bản 23.26) | users, shops, categories, products (giá, tồn kho), orders, order_items, payments, vouchers, flash_sales |
| MongoDB 7 (replica set) | product_details (thuộc tính linh hoạt), reviews, carts, activity_logs |

Bảng phân công chi tiết: [docs/phan-cong.html](docs/phan-cong.html)

## Yêu cầu cài đặt

- Docker Desktop (cấp cho Docker ít nhất 4GB RAM)
- Node.js 20 trở lên
- Tuỳ chọn: SQL Developer / DBeaver (Oracle), MongoDB Compass

## Chạy 2 cơ sở dữ liệu (Oracle + MongoDB)

Cả 2 DB chạy trong Docker, cấu hình nằm ở [docker-compose.yml](docker-compose.yml). Không cần cài Oracle hay MongoDB lên máy.

| Container | Image | Cổng trên máy | Ghi chú |
|---|---|---|---|
| `bkmart-oracle` | `gvenzl/oracle-free:23` | `1521` | PDB `FREEPDB1`, schema `BKMART`, múi giờ `Asia/Ho_Chi_Minh` |
| `bkmart-mongo` | `mongo:7.0` | `27017` | Replica set 1 node `rs0` (bắt buộc để dùng transaction), tự khởi tạo ở healthcheck |

### Bước 1: Mở Docker Desktop

Mở Docker Desktop và đợi biểu tượng cá voi báo **Engine running**.
Vào *Settings → Resources* cấp cho Docker **ít nhất 4GB RAM**, vì Oracle cần khoảng 2GB.

### Bước 2: Khởi động

```bash
cp .env.example .env       # lần đầu: tạo file cấu hình (mật khẩu, chuỗi kết nối)
docker compose up -d       # hoặc: npm run db:up
```

Lần đầu Docker phải tải image (Oracle khoảng 1,5GB, Mongo khoảng 300MB), rồi Oracle tự khởi tạo database mất 2–5 phút.
Các lần sau chỉ mất khoảng 30 giây – 1 phút.

### Bước 3: Kiểm tra cả 2 đã sẵn sàng

```bash
docker compose ps
```

Cột `STATUS` của cả 2 container phải là `Up … (healthy)`. Nếu còn `(health: starting)` thì đợi thêm.
Muốn xem Oracle đang khởi tạo tới đâu:

```bash
docker compose logs -f oracle      # thấy "DATABASE IS READY TO USE!" là xong, Ctrl+C để thoát
```

Lần đầu chạy (hoặc sau khi xóa sạch dữ liệu), tạo bảng và dữ liệu mẫu bằng `npm run db:reset`, xem mục [Tạo schema và dữ liệu mẫu](#tạo-schema-và-dữ-liệu-mẫu).

### Bước 4: Kết nối

| | Giá trị |
|---|---|
| Oracle (ứng dụng) | host `localhost`, port `1521`, **service name** `FREEPDB1`, user `bkmart` / `bkmart123` |
| Oracle (quản trị, xem `DBA_*`, `V$*`) | user `system` / `BkSys#2026` (cùng service name `FREEPDB1`) |
| MongoDB | `mongodb://localhost:27017/?replicaSet=rs0`, database `bkmart`, không cần mật khẩu |

Dòng lệnh, vào thẳng trong container:

```bash
docker exec -it bkmart-oracle sqlplus bkmart/bkmart123@FREEPDB1
```

```bash
docker exec -it bkmart-mongo mongosh bkmart
```

Một số lệnh hay dùng:

```sql
-- trong sqlplus
SET LINES 200 PAGES 50
SELECT table_name, num_rows FROM user_tables ORDER BY 1;
SELECT * FROM orders FETCH FIRST 10 ROWS ONLY;
```

```js
// trong mongosh
show collections
db.product_details.findOne()
db.reviews.countDocuments({ rating: 5 })
```

Gõ `exit` để thoát. Công cụ có giao diện (tùy chọn):
- **Oracle:** [DBeaver Community](https://dbeaver.io) hoặc extension *Oracle SQL Developer* cho VS Code. Khi tạo kết nối, chọn **Service name** = `FREEPDB1` (không phải SID). Lần đầu DBeaver sẽ hỏi tải driver JDBC, bấm đồng ý.
- **MongoDB:** [MongoDB Compass](https://www.mongodb.com/products/compass), dán chuỗi `mongodb://localhost:27017/?replicaSet=rs0`.

### Dừng, khởi động lại, xóa sạch

```bash
docker compose stop        # dừng tạm, giữ nguyên dữ liệu
docker compose start       # chạy lại sau khi stop
docker compose down        # xóa container nhưng GIỮ dữ liệu (nằm trong volume oracle-data, mongo-data) = npm run db:down
docker compose down -v     # XÓA SẠCH cả dữ liệu; lần sau Oracle khởi tạo lại 2-5 phút, rồi phải chạy npm run db:reset
```

Bạn không cần dừng DB sau mỗi buổi làm. Khi tắt máy, container dừng theo; mở lại Docker Desktop rồi `docker compose up -d` là dữ liệu vẫn còn nguyên.
Chỉ cần sinh lại dữ liệu (không động tới Docker) thì dùng `npm run db:seed`.

### Sự cố thường gặp

| Lỗi | Cách sửa |
|---|---|
| `failed to connect to the docker API … dockerDesktopLinuxEngine` | Docker Desktop chưa chạy hoặc đang khởi động: mở Docker Desktop, đợi *Engine running* |
| `Bind for 0.0.0.0:1521 failed: port is already allocated` (hoặc `27017`) | Máy đang có Oracle/MongoDB cài sẵn chiếm cổng: tắt service đó (Windows: *Services* → dừng `OracleService…` / `MongoDB`), hoặc đổi cổng bên trái trong `docker-compose.yml` (vd `"1522:1521"`) và sửa `.env` cho khớp |
| Oracle mãi `(health: starting)` hoặc `unhealthy` | Lần đầu cần 2–5 phút; xem `docker compose logs -f oracle`. Nếu báo thiếu bộ nhớ thì tăng RAM cho Docker |
| `ORA-12514: … listener does not currently know of service` | Oracle chưa mở xong `FREEPDB1`: đợi container `healthy` rồi thử lại |
| Backend báo `Không khởi động được API. Đã chạy docker compose up -d chưa?` | Một trong 2 DB chưa `healthy`, hoặc `.env` sai mật khẩu/cổng |
| `Transaction numbers are only allowed on a replica set member` | Replica set Mongo chưa khởi tạo: `docker compose restart mongo`, đợi `healthy`. Vẫn lỗi thì chạy `docker exec -it bkmart-mongo mongosh --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'localhost:27017'}]})"` |
| Chạy `docker exec … /opt/bkmart/...` trên Git Bash báo không thấy file | Git Bash tự đổi đường dẫn `/opt/...`: chạy `export MSYS_NO_PATHCONV=1` trước (hoặc dùng PowerShell / CMD) |
| Script `.sh` báo `$'\r': command not found` | File bị đổi sang xuống dòng CRLF. Repo đã có `.gitattributes` ép LF; nếu clone trước khi có file này thì chạy `git rm --cached -r . && git reset --hard` để lấy lại file |
| Muốn làm lại từ đầu | `docker compose down -v`, `docker compose up -d`, đợi `healthy`, rồi `npm run db:reset` |

## Chạy ứng dụng

### Tạo schema và dữ liệu mẫu

Thiết kế chi tiết và ERD: [docs/database-design.md](docs/database-design.md).

```bash
npm install          # cài thư viện cho mọi workspace (lần đầu)
npm run db:reset     # = db:schema (tạo lại bảng/collection) + db:seed (sinh dữ liệu)
npm run db:seed      # chỉ sinh lại dữ liệu, giữ schema
```

`db:seed` xóa dữ liệu cũ, đưa IDENTITY về 1 và sinh lại **đúng cùng một bộ dữ liệu** mỗi lần chạy
(faker có seed cố định). Nhờ vậy cả nhóm cùng thấy "sản phẩm số 1", "đơn hàng số 1" giống nhau.

| Dữ liệu | Số lượng |
|---|---|
| Oracle | 551 users (1 admin, 50 seller, 500 buyer), 50 shop, 27 danh mục, 2.000 sản phẩm, 17 voucher, 5.000 đơn hàng trải dài 12 tháng, 7.640 dòng chi tiết đơn, 6 flash sale (2 đang diễn ra) |
| MongoDB | 2.000 product_details, ~3.500 review, 120 giỏ hàng, 3.000 log |

Muốn dữ liệu lớn hơn: `SEED_SCALE=3 npm run db:seed` (dữ liệu benchmark hàng triệu dòng do TV2 làm riêng).

**Tài khoản demo** (mật khẩu `123456`): `admin@bkmart.vn`, `seller1@bkmart.vn` … `seller50@bkmart.vn`,
`buyer1@bkmart.vn` … `buyer500@bkmart.vn`. Seller 1 và buyer 1 có nhiều đơn nhất, nên dùng hai tài khoản này để demo.

> Container Oracle chạy múi giờ `Asia/Ho_Chi_Minh` để `SYSTIMESTAMP` khớp với giờ mà Node ghi vào DB.

Có thể chạy script SQL/JS bằng tay (trên Git Bash, đặt `export MSYS_NO_PATHCONV=1` trước để đường dẫn `/opt/...` không bị đổi):

```bash
# Oracle: xóa bảng cũ (nếu có), tạo bảng, tạo index cho khóa ngoại
docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/oracle/00_drop_all.sql
docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/oracle/01_schema.sql
docker exec -i bkmart-oracle sqlplus -s bkmart/bkmart123@FREEPDB1 @/opt/bkmart/oracle/02_base_indexes.sql

# MongoDB: tạo collection + validator + unique index (chạy lại nhiều lần được)
docker exec -i bkmart-mongo mongosh bkmart --quiet /opt/bkmart/mongo/01_collections.js
```

### Chạy backend

```bash
npm run dev:backend  # API tại http://localhost:4000/api
npm run smoke        # (terminal khác) kiểm tra nhanh các API
```

Hướng dẫn viết module mới, cách dùng transaction và quy ước API: [backend/README.md](backend/README.md).

### Chạy frontend

```bash
npm run dev:frontend # http://localhost:5173 (cần backend đang chạy)
```

Mỗi chức năng của TV1–TV4 đã có sẵn trang và route, đang hiện khung vàng "Chưa làm" ghi người phụ trách và API cần viết.
Hướng dẫn: [frontend/README.md](frontend/README.md).

### Chạy thí nghiệm của các topic

```bash
npm run topic -- 01-storage                  # chạy oracle/*.sql rồi mongo/*.js, lưu output vào topics/01-storage/results/
npm run topic -- 01-storage --only=mongo     # chỉ phía MongoDB
npm run topic -- 01-storage --file=02        # chỉ các file có "02" trong tên
npm run topic -- 01-storage --file=99 --cleanup   # dọn bảng/collection thí nghiệm (tiền tố exp_)
```

Quy ước của runner (`topics/_tools/run-topic.mjs`):
- `.sql` chạy bằng user `bkmart`. Đặt `-- @run-as: system` hoặc `-- @run-as: sysdba` ở đầu file để đổi user.
- `.sh` chạy bên trong container Oracle; thêm `# @container: mongo` để chạy trong container Mongo.
- `.js` chạy bằng mongosh.

Mỗi topic có `README.md` là bản nháp chương báo cáo, viết theo [topics/_TEMPLATE.md](topics/_TEMPLATE.md).
Đã xong: [01-storage](topics/01-storage/README.md), [03-transaction](topics/03-transaction/README.md) (TV3),
[06-backup-recovery](topics/06-backup-recovery/README.md) (TV1).

> `topics/06-backup-recovery/oracle/03_rman_pitr.sh` bật ARCHIVELOG (khởi động lại Oracle ở lần chạy đầu)
> và đưa PDB về thời điểm trước sự cố. Chỉ chạy khi không có ai đang demo trên DB.

## Cấu trúc thư mục

```
docker-compose.yml   Oracle + MongoDB
database/            oracle/ (DDL, seed SQL) · mongo/ (validator, index) · seed/ (script sinh dữ liệu)
backend/             Express MVC
frontend/            React + Vite
topics/              mỗi topic 1 thư mục: README.md · oracle/ · mongo/ · results/
docs/                báo cáo, biên bản họp, ERD, API
backups/             file backup sinh ra khi demo (không commit)
```

## Quy ước làm việc

- Mỗi người làm trên nhánh riêng (`tv2/indexing`, `tv3/checkout`, ...), merge vào `main` qua Pull Request.
- Muốn đổi schema chung: tạo file migration mới trong `database/oracle/` và báo nhóm.
- SQL luôn dùng bind variable (`:id`), không nối chuỗi.
- Mỗi demo topic viết theo mẫu [topics/_TEMPLATE.md](topics/_TEMPLATE.md).
- Biên bản họp lưu ở `docs/meeting-minutes/YYYY-MM-DD.md`, theo [mẫu](docs/meeting-minutes/_TEMPLATE.md).
