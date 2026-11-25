SET SERVEROUTPUT ON
WHENEVER SQLERROR EXIT SQL.SQLCODE
MERGE INTO exp_t03_durability d USING (SELECT 'COMMITTED_BEFORE_KILL' marker FROM dual) s ON (d.marker=s.marker)
WHEN NOT MATCHED THEN INSERT (marker) VALUES (s.marker);
COMMIT WRITE IMMEDIATE WAIT;
SELECT marker, created_at FROM exp_t03_durability WHERE marker='COMMITTED_BEFORE_KILL';
PROMPT Marker is committed with WAIT. Crash/restart verification is manual and opt-in; see README.
