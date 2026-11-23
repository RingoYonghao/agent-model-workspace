select id, name, type, parent_id, path, platform, content_type, code
from system_menu
where name like '%报表%' or path like '%report%'
order by id;
