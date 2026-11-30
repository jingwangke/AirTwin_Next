-- Keep existing database records intact while hiding retired upstream entrypoints.
UPDATE sys_menu SET visible='1', status='1'
WHERE menu_id IN (3,4,104,107,110,111,112,113,114,115,116,117)
   OR parent_id IN (3,4,104,107,110,111,112,113,114,115,116,117);
