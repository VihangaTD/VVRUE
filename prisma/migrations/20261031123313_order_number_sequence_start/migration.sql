-- Make 1001 the sequence's START value (not just its current value) so that
-- TRUNCATE ... RESTART IDENTITY and sequence resets keep human-readable order
-- numbers at VV-001001 and above. Does not change the current position.
ALTER SEQUENCE "Order_orderNumber_seq" START WITH 1001;
