-- Kundennummern-Praefix ELC- wird zu ADT-. Bestehende Nummern werden umgestellt, offene Einmalcodes bleiben gueltig (sie haengen an users.id).
alter table users alter column customer_no set default ('ADT-' || lpad(nextval('customer_no_seq')::text, 6, '0'));
update users set customer_no = 'ADT-' || substr(customer_no, 5) where customer_no like 'ELC-%';
