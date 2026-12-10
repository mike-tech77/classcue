-- Run this ONCE on a database that was created before passwords existed.
-- (A brand-new database made with schema.sql already has the column.)
USE classcue;
ALTER TABLE students ADD COLUMN password_hash VARCHAR(200) NULL;
