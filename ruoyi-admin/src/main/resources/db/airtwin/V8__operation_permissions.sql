-- Register AirTwin actions in the existing RuoYi role/menu tree, with no user grants.
INSERT INTO sys_menu (menu_name, parent_id, order_num, path, menu_type, visible, status, icon, create_by, create_time)
VALUES ('AirTwin 操作权限', 0, 90, 'airtwin-permissions', 'M', '1', '0', 'lock', 'airtwin', CURRENT_TIMESTAMP);
SET @airtwin_permission_menu := LAST_INSERT_ID();

INSERT INTO sys_menu (menu_name, parent_id, order_num, menu_type, visible, status, perms, create_by, create_time) VALUES
    ('提交计算', @airtwin_permission_menu, 1, 'F', '1', '0', 'airtwin:job:submit', 'airtwin', CURRENT_TIMESTAMP),
    ('航线重规划', @airtwin_permission_menu, 2, 'F', '1', '0', 'airtwin:job:replan', 'airtwin', CURRENT_TIMESTAMP),
    ('导出结果', @airtwin_permission_menu, 3, 'F', '1', '0', 'airtwin:job:export', 'airtwin', CURRENT_TIMESTAMP),
    ('删除计算记录', @airtwin_permission_menu, 4, 'F', '1', '0', 'airtwin:job:delete', 'airtwin', CURRENT_TIMESTAMP),
    ('删除项目', @airtwin_permission_menu, 5, 'F', '1', '0', 'airtwin:project:delete', 'airtwin', CURRENT_TIMESTAMP);
