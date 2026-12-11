-- @implements-requirement HALL-TR-CEM-010
-- Apply the cemetery defaults once; a later administrator change must survive upgrades.
DO $$
BEGIN
  IF EXISTS (SELECT FROM hall_meta.data_migration WHERE name='cemetery-authorization-defaults') THEN RETURN; END IF;
  INSERT INTO hall.authorization_grant(role,access,condition)
    SELECT d.role,d.access,d.condition FROM hall.authorization_default_grant d
    JOIN hall.authorization_role r ON r.id=d.role
    WHERE d.access = 'cemetery.manage'
    ON CONFLICT (role,access) DO NOTHING;
  INSERT INTO hall_meta.data_migration(name) VALUES ('cemetery-authorization-defaults');
END $$;
