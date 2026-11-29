alter table intelligence.source_registry alter column enabled set default false;
update intelligence.source_registry set enabled = false;
