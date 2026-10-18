# BKMart — Sàn TMĐT trên Oracle + MongoDB

BTL môn Hệ Quản trị Cơ sở Dữ liệu (HK261, lớp L01). BKMart là sàn thương mại điện tử kiểu Shopee
với 3 vai trò: người mua, người bán (shop) và admin. Dữ liệu được lưu theo mô hình **polyglot**:

| DBMS | Dữ liệu |
|------|---------|
| Oracle 23ai Free | users, shops, categories, products (giá, tồn kho), orders, order_items, payments, vouchers, flash_sales |
| MongoDB 7 (replica set) | product_details (thuộc tính linh hoạt), reviews, carts, activity_logs |

Bảng phân công chi tiết: [docs/phan-cong.html](docs/phan-cong.html)

## Yêu cầu cài đặt

- Docker Desktop (cấp cho Docker ít nhất 4GB RAM)
- Node.js 20 trở lên
- Tuỳ chọn: SQL Developer / DBeaver (Oracle), MongoDB Compass

## Chạy dự án

```bash
cp .env.example .env
docker compose up -d
docker compose ps          # đợi cả oracle và mongo đều "healthy"
```

Thông tin kết nối mặc định:

| | Giá trị |
|---|---|
| Oracle | `localhost:1521/FREEPDB1`, user `bkmart` / `bkmart123` |
| Oracle (quản trị) | user `system` / `BkSys#2026` |
| MongoDB | `mongodb://localhost:27017/?replicaSet=rs0`, database `bkmart` |

Vào shell trong container:

```bash
docker exec -it bkmart-oracle sqlplus bkmart/bkmart123@FREEPDB1
docker exec -it bkmart-mongo mongosh bkmart
```

> Các bước tạo schema, seed, chạy backend/frontend sẽ được bổ sung ở các bước tiếp theo.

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
