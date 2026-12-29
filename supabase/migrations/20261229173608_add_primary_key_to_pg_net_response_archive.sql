alter table private.pg_net_http_response_archive
  add column archive_id bigint generated always as identity;
alter table private.pg_net_http_response_archive
  add constraint pg_net_http_response_archive_pkey primary key (archive_id);