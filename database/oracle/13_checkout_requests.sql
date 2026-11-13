-- Non-destructive migration. DDL runs separately from business transactions.
-- SQL*Plus: @/opt/bkmart/oracle/13_checkout_requests.sql
WHENEVER SQLERROR EXIT SQL.SQLCODE
SET DEFINE OFF
BEGIN
  EXECUTE IMMEDIATE q'[
    CREATE TABLE checkout_requests (
      buyer_id      NUMBER NOT NULL,
      checkout_id   VARCHAR2(36) NOT NULL,
      request_hash  VARCHAR2(64) NOT NULL,
      items_json    CLOB NOT NULL,
      response_json CLOB,
      cleanup_done  NUMBER(1) DEFAULT 0 NOT NULL,
      created_at    TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
      CONSTRAINT pk_checkout_requests PRIMARY KEY (buyer_id, checkout_id),
      CONSTRAINT fk_checkout_buyer FOREIGN KEY (buyer_id) REFERENCES users(user_id),
      CONSTRAINT ck_checkout_cleanup CHECK (cleanup_done IN (0,1)),
      CONSTRAINT ck_checkout_items CHECK (items_json IS JSON),
      CONSTRAINT ck_checkout_response CHECK (response_json IS JSON)
    )
  ]';
EXCEPTION WHEN OTHERS THEN
  IF SQLCODE != -955 THEN RAISE; END IF;
END;
/
BEGIN
  EXECUTE IMMEDIATE 'CREATE INDEX ix_checkout_cleanup ON checkout_requests (cleanup_done, created_at)';
EXCEPTION WHEN OTHERS THEN
  IF SQLCODE != -955 THEN RAISE; END IF;
END;
/
PROMPT >> 13_checkout_requests.sql: ready
