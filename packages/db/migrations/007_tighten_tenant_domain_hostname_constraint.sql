alter table tenant_domains
  drop constraint tenant_domains_hostname_chk,
  add constraint tenant_domains_hostname_chk
    check (
      hostname::text = lower(btrim(hostname::text))
      and length(hostname::text) <= 253
      and hostname::text ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'
    );
