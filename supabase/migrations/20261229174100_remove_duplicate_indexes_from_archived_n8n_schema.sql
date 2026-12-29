drop index n8n_backup_20261210."IDX_a30d560207c4071d98aa03c179";
drop index n8n_backup_20261210."IDX_fc7bf858660bfafd19181e8e35";

alter table n8n_backup_20261210.credentials_entity
  drop constraint credentials_entity_pkey;
alter table n8n_backup_20261210.credentials_entity
  add constraint credentials_entity_pkey primary key using index pk_credentials_entity_id;

alter table n8n_backup_20261210.tag_entity
  drop constraint tag_entity_pkey;
alter table n8n_backup_20261210.tag_entity
  add constraint tag_entity_pkey primary key using index pk_tag_entity_id;

alter table n8n_backup_20261210.workflow_entity
  drop constraint workflow_entity_pkey;
alter table n8n_backup_20261210.workflow_entity
  add constraint workflow_entity_pkey primary key using index pk_workflow_entity_id;