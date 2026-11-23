-- Runs only on first initialization of the dedicated new database volume.
DELETE FROM sys_user_role WHERE user_id <> 1;
DELETE FROM sys_user_post WHERE user_id <> 1;
DELETE FROM sys_user WHERE user_id <> 1;
UPDATE sys_user SET user_name='airtwin', password='!AIRTWIN_UNINITIALIZED!', nick_name='AirTwin Administrator',
  email='', phonenumber='', avatar='' WHERE user_id=1;
UPDATE sys_config SET config_value='false' WHERE config_key='sys.account.registerUser';
UPDATE sys_config SET config_value='' WHERE config_key='sys.user.initPassword';
UPDATE sys_config SET config_value='4' WHERE config_key='sys.account.chrtype';
-- Hide upstream operational features that are not part of the first-stage platform.
UPDATE sys_menu SET visible='1' WHERE menu_id IN (3, 109, 115, 116, 117);
