[CmdletBinding()]
param(
    [ValidateSet('seed', 'cleanup')]
    [string]$Action = 'seed',

    [string]$Database = 'agent-sys',
    [string]$DbHost = '127.0.0.1',
    [string]$DbPort = '5432',
    [string]$DbUser = 'postgres',
    [string]$DbPassword = 'postgres',
    [string]$RedisHost = '127.0.0.1',
    [string]$RedisPort = '6379',
    [string]$RedisPassword = $(if ($env:E2E_REDIS_PASSWORD) { $env:E2E_REDIS_PASSWORD } else { '123456' }),
    [string]$LoginName = 'qa-user',
    [string]$Password = $(if ($env:E2E_QA_PASSWORD) { $env:E2E_QA_PASSWORD } else { 'QaTest123!' })
)

$ErrorActionPreference = 'Stop'

$psql = $env:AGENT_PSQL
if ([string]::IsNullOrWhiteSpace($psql)) {
    $psql = 'F:\ProgramFiles\PostgreSQL\17\bin\psql.exe'
}
if (-not (Test-Path -LiteralPath $psql)) {
    throw "psql not found: $psql"
}

$tenantA = 'qa_tenant_a_001'
$tenantB = 'qa_tenant_b_001'
$adminA = 'qa_admin_a_001'
$adminB = 'qa_admin_b_001'
$adminRoleA = 'qa_admin_role_a_001'
$adminRoleB = 'qa_admin_role_b_001'
$memberA = 'qa_member_a_001'
$memberB = 'qa_member_b_001'
$memberRoleA = 'qa_member_role_a_001'
$memberRoleB = 'qa_member_role_b_001'
$accountShared = 'qa_account_shared_001'
$channelAdminA = 'qa_channel_admin_a_001'
$channelAdminB = 'qa_channel_admin_b_001'
$channelMemberA = 'qa_channel_member_a_001'
$channelMemberB = 'qa_channel_member_b_001'
$expiredEmailCodeId = 'qa_email_code_expired_001'
$expiredEmailCodeEmail = 'qa-expired@example.com'
$loginEmailCodeId = 'qa_email_code_login_001'
$resetEmailCodeId = 'qa_email_code_reset_001'
$loginEmailCodeEmail = 'qa-email-login@example.com'
$hostA = 'e2e-auth.hlw.test'
$hostB = 'e2e-tenant-b.hlw.test'

$userIds = @($adminA, $adminB, $memberA, $memberB)
$userList = ($userIds | ForEach-Object { "'$_'" }) -join ','
$tenantList = "'$tenantA','$tenantB'"

$env:PGPASSWORD = $DbPassword

function Invoke-Psql([string]$Sql) {
    $Sql | & $psql -h $DbHost -p $DbPort -U $DbUser -d $Database -v ON_ERROR_STOP=1 -q
    if ($LASTEXITCODE -ne 0) {
        throw 'psql command failed'
    }
}

function Clear-QaPermissionCache {
    $redisCli = $env:AGENT_REDIS_CLI
    if ([string]::IsNullOrWhiteSpace($redisCli)) {
        $redisCli = 'F:\ProgramFiles\Redis-8.8.0-Windows-x64-msys2\redis-cli.exe'
    }
    if (-not (Test-Path -LiteralPath $redisCli)) {
        return
    }
    $redisArgs = @('-h', $RedisHost, '-p', $RedisPort)
    if (-not [string]::IsNullOrWhiteSpace($RedisPassword)) {
        $redisArgs += @('-a', $RedisPassword, '--no-auth-warning')
    }
    $redisArgs += @(
        'DEL',
        "user_role_ids:$adminA",
        "user_role_ids:$adminB",
        "role:${tenantA}:$adminRoleA",
        "role:${tenantA}:$memberRoleA",
        "role:${tenantB}:$adminRoleB",
        "role:${tenantB}:$memberRoleB",
        "menu_role_ids:${tenantA}:373",
        "menu_role_ids:${tenantA}:404",
        "menu_role_ids:${tenantA}:405",
        "menu_role_ids:${tenantA}:406",
        "menu_role_ids:${tenantA}:menu_member_user_reset_password",
        "menu_role_ids:${tenantB}:373",
        "menu_role_ids:${tenantB}:404",
        "menu_role_ids:${tenantB}:405",
        "menu_role_ids:${tenantB}:406",
        "menu_role_ids:${tenantB}:menu_member_user_reset_password"
    )
    $redisDeleteResult = & $redisCli @redisArgs
    if ($LASTEXITCODE -ne 0) {
        throw 'failed to invalidate QA permission cache in Redis'
    }
    Write-Verbose "Deleted QA permission cache keys: $redisDeleteResult"
}

$cleanupSql = @"
BEGIN;

DELETE FROM system_email_code WHERE id IN ('$expiredEmailCodeId', '$loginEmailCodeId', '$resetEmailCodeId');

DELETE FROM archive_entry
 WHERE record_id IN (
     SELECT id FROM archive_record WHERE user_id IN ($userList)
 );
DELETE FROM archive_record_tag
 WHERE record_id IN (
     SELECT id FROM archive_record WHERE user_id IN ($userList)
 );
DELETE FROM document_export_log
 WHERE record_id IN (
     SELECT id FROM archive_record WHERE user_id IN ($userList)
 )
    OR user_id IN ($userList);
DELETE FROM document_generated_file
 WHERE record_id IN (
     SELECT id FROM archive_record WHERE user_id IN ($userList)
 )
    OR user_id IN ($userList);
DELETE FROM insight_session
 WHERE record_id IN (
     SELECT id FROM archive_record WHERE user_id IN ($userList)
 );
DELETE FROM archive_record WHERE user_id IN ($userList);
DELETE FROM archive_group WHERE user_id IN ($userList);
DELETE FROM archive_tag WHERE user_id IN ($userList);

DELETE FROM member_login_binding WHERE account_id = '$accountShared';
DELETE FROM member_user_role WHERE member_user_id IN ($userList);
DELETE FROM member_user_credential WHERE member_user_id IN ($userList);
DELETE FROM member_user WHERE id IN ($userList);
DELETE FROM member_account WHERE id = '$accountShared';

DELETE FROM system_oauth2_access_token
 WHERE tenant_id IN ($tenantList) OR user_id IN ($userList);
DELETE FROM system_oauth2_refresh_token
 WHERE tenant_id IN ($tenantList) OR user_id IN ($userList);
DELETE FROM system_auth_session
 WHERE tenant_id IN ($tenantList) OR user_id IN ($userList);
DELETE FROM system_auth_security_event
 WHERE tenant_id IN ($tenantList) OR user_id IN ($userList);
DELETE FROM system_user_mfa_factor WHERE user_id IN ($userList);
DELETE FROM system_user_mfa_recovery_code WHERE user_id IN ($userList);
DELETE FROM system_user_role WHERE user_id IN ($userList);
DELETE FROM system_role_menu WHERE role_id IN ('$adminRoleA', '$adminRoleB');
DELETE FROM system_users WHERE id IN ($userList);

DELETE FROM system_tenant_channel_auth WHERE tenant_id IN ($tenantList);
DELETE FROM system_tenant_channel WHERE tenant_id IN ($tenantList);
DELETE FROM system_role WHERE id IN (
    '$adminRoleA', '$adminRoleB', '$memberRoleA', '$memberRoleB'
);
DELETE FROM system_tenant WHERE id IN ($tenantList);

COMMIT;
"@

if ($Action -eq 'cleanup') {
    Invoke-Psql $cleanupSql
    Clear-QaPermissionCache
    Write-Output 'QA fullstack data removed.'
    exit 0
}

$passwordMaterial = @"
const crypto = require('crypto');
const password = process.env.QA_E2E_PASSWORD;
const salt = Buffer.from('8899aabbccddeeff0011223344556677', 'hex');
const digest = crypto.createHash('sm3')
  .update(Buffer.from(password, 'utf8').toString('base64'))
  .digest();
let current = digest;
for (let i = 0; i < 1000; i++) {
  current = crypto.createHash('sm3').update(Buffer.concat([salt, current])).digest();
}
process.stdout.write(JSON.stringify({ digest: digest.toString('hex'), stored: 'sm3`$1000`$' + current.toString('hex') }));
"@
$env:QA_E2E_PASSWORD = $Password
$encoded = node -e $passwordMaterial
if ($LASTEXITCODE -ne 0) {
    throw 'failed to calculate SM3 QA password'
}
$passwordInfo = $encoded | ConvertFrom-Json
$storedHash = [string]$passwordInfo.stored
$digest = [string]$passwordInfo.digest
$salt = '8899aabbccddeeff0011223344556677'

$seedSql = @"
BEGIN;

INSERT INTO system_tenant (
    id, name, admin_user_id, contact_name, contact_mobile, status, package_id,
    expire_time, account_count, creator, create_time, updater, update_time, deleted,
    external_identity_join_policy, pending_assignment_tenant
) VALUES
    ('$tenantA', 'QA Tenant A', '$adminA', 'QA A', '', 0,
     (SELECT package_id FROM system_tenant WHERE deleted = 0 ORDER BY create_time LIMIT 1),
     now() + interval '10 years', 1, 'qa-seed', now(), 'qa-seed', now(), 0,
     'AUTO_JOIN', false),
    ('$tenantB', 'QA Tenant B', '$adminB', 'QA B', '', 0,
     (SELECT package_id FROM system_tenant WHERE deleted = 0 ORDER BY create_time LIMIT 1),
     now() + interval '10 years', 1, 'qa-seed', now(), 'qa-seed', now(), 0,
     'AUTO_JOIN', false);

INSERT INTO system_role (
    id, name, code, sort, data_scope, data_scope_dept_ids, status, type, remark,
    creator, create_time, updater, update_time, deleted, tenant_id, principal_type
) VALUES
    ('$adminRoleA', 'QA Tenant Admin A', 'qa_tenant_admin_a', 1, 1, '', 0, 1, 'QA fixture',
     'qa-seed', now(), 'qa-seed', now(), 0, '$tenantA', 'ADMIN'),
    ('$adminRoleB', 'QA Tenant Admin B', 'qa_tenant_admin_b', 1, 1, '', 0, 1, 'QA fixture',
     'qa-seed', now(), 'qa-seed', now(), 0, '$tenantB', 'ADMIN'),
    ('$memberRoleA', 'QA Member Default A', 'member_normal', 1, 1, '', 0, 1, 'QA fixture',
     'qa-seed', now(), 'qa-seed', now(), 0, '$tenantA', 'MEMBER'),
    ('$memberRoleB', 'QA Member Default B', 'member_normal', 1, 1, '', 0, 1, 'QA fixture',
     'qa-seed', now(), 'qa-seed', now(), 0, '$tenantB', 'MEMBER');

INSERT INTO system_users (
    id, username, password, nickname, remark, post_ids, email, mobile, sex,
    avatar, status, login_ip, login_date, creator, create_time, updater, update_time,
    deleted, tenant_id, password_salt, approval_status, approved_by_admin_id,
    approved_time, approval_remark, must_change_password, password_changed_at,
    password_expires_at
) VALUES
    ('$adminA', 'qa-admin-a', '$storedHash', 'QA Admin A', 'QA fixture', NULL,
     'qa-admin-a@example.test', '', 0, '', 0, '', NULL, 'qa-seed', now(), 'qa-seed',
     now(), 0, '$tenantA', '$salt', 'APPROVED', 'qa-seed', now(), 'QA fixture', false,
     now(), NULL),
    ('$adminB', 'qa-admin-b', '$storedHash', 'QA Admin B', 'QA fixture', NULL,
     'qa-admin-b@example.test', '', 0, '', 0, '', NULL, 'qa-seed', now(), 'qa-seed',
     now(), 0, '$tenantB', '$salt', 'APPROVED', 'qa-seed', now(), 'QA fixture', false,
     now(), NULL);

INSERT INTO system_user_role (
    id, user_id, role_id, creator, create_time, updater, update_time, deleted, tenant_id
) VALUES
    ('qa_user_role_admin_a', '$adminA', '$adminRoleA', 'qa-seed', now(), 'qa-seed', now(), 0, '$tenantA'),
    ('qa_user_role_admin_b', '$adminB', '$adminRoleB', 'qa-seed', now(), 'qa-seed', now(), 0, '$tenantB');

INSERT INTO system_role_menu (
    id, role_id, menu_id, creator, create_time, updater, update_time, deleted, tenant_id
) VALUES
    ('qa_role_menu_admin_a_root', '$adminRoleA', '373', 'qa-seed', now(), 'qa-seed', now(), 0, '$tenantA'),
    ('qa_role_menu_admin_a_page', '$adminRoleA', '404', 'qa-seed', now(), 'qa-seed', now(), 0, '$tenantA'),
    ('qa_role_menu_admin_a_query', '$adminRoleA', '405', 'qa-seed', now(), 'qa-seed', now(), 0, '$tenantA'),
    ('qa_role_menu_admin_a_update', '$adminRoleA', '406', 'qa-seed', now(), 'qa-seed', now(), 0, '$tenantA'),
    ('qa_role_menu_admin_a_reset', '$adminRoleA', 'menu_member_user_reset_password', 'qa-seed', now(), 'qa-seed', now(), 0, '$tenantA');

INSERT INTO member_account (
    id, public_id, status, security_version, last_login_time, creator, create_time,
    updater, update_time, deleted, login_name, login_name_normalized
) VALUES (
    '$accountShared', 'qa-public-shared-001', 0, 0, NULL, 'qa-seed', now(),
    'qa-seed', now(), 0, '$LoginName', lower('$LoginName')
);

INSERT INTO member_login_binding (
    id, account_id, login_identifier_type, identifier_display, identifier_normalized,
    verified, status, creator, create_time, updater, update_time, deleted
) VALUES (
    'qa_binding_email_001', '$accountShared', 'EMAIL', '$loginEmailCodeEmail',
    '$loginEmailCodeEmail', true, 0, 'qa-seed', now(), 'qa-seed', now(), 0
);

INSERT INTO member_user (
    id, nickname, name, sex, birthday, area_id, remark, point, avatar, status, mobile,
    email, register_ip, login_ip, login_date, tag_ids, level_id, experience, group_id,
    creator, create_time, updater, update_time, deleted, tenant_id, register_terminal,
    member_kind, device_id, merged_user_id, account_id, login_name,
    login_name_normalized, password_setup_status, tenant_membership_source,
    tenant_membership_status, assigned_target_tenant_id, assigned_time,
    assigned_by_admin_id, assignment_remark
) VALUES
    ('$memberA', 'QA Member A', 'QA Member A', 1, NULL, NULL, 'QA fixture', 0, '', 0,
     NULL, '$loginEmailCodeEmail', '127.0.0.1', '', NULL, NULL, NULL, 0, NULL, 'qa-seed', now(),
     'qa-seed', now(), 0, '$tenantA', 1, 0, NULL, NULL, '$accountShared', '$LoginName',
     lower('$LoginName'), 'CONFIGURED', 'SELF_REGISTER', 'ACTIVE', NULL, NULL, NULL, NULL),
    ('$memberB', 'QA Member B', 'QA Member B', 1, NULL, NULL, 'QA fixture', 0, '', 0,
     NULL, '$loginEmailCodeEmail', '127.0.0.1', '', NULL, NULL, NULL, 0, NULL, 'qa-seed', now(),
     'qa-seed', now(), 0, '$tenantB', 1, 0, NULL, NULL, '$accountShared', '$LoginName',
     lower('$LoginName'), 'CONFIGURED', 'SELF_REGISTER', 'ACTIVE', NULL, NULL, NULL, NULL);

INSERT INTO member_user_credential (
    id, tenant_id, member_user_id, credential_type, password_hash, password_salt,
    status, security_version, password_changed_at, last_used_time, creator,
    create_time, updater, update_time, deleted
) VALUES
    ('qa_credential_a_001', '$tenantA', '$memberA', 'PASSWORD', '$storedHash', '$salt',
     0, 0, now(), NULL, 'qa-seed', now(), 'qa-seed', now(), 0),
    ('qa_credential_b_001', '$tenantB', '$memberB', 'PASSWORD', '$storedHash', '$salt',
     0, 0, now(), NULL, 'qa-seed', now(), 'qa-seed', now(), 0);

INSERT INTO member_user_role (
    id, tenant_id, member_user_id, role_id, source, effective_from, effective_until,
    creator, create_time, updater, update_time, deleted
) VALUES
    ('qa_member_user_role_a', '$tenantA', '$memberA', '$memberRoleA', 'MANUAL', now(), NULL,
     'qa-seed', now(), 'qa-seed', now(), 0),
    ('qa_member_user_role_b', '$tenantB', '$memberB', '$memberRoleB', 'MANUAL', now(), NULL,
     'qa-seed', now(), 'qa-seed', now(), 0);

INSERT INTO system_tenant_channel (
    id, tenant_id, channel_code, channel_type, channel_identifier, path_prefix,
    provider_code, status, is_default, branding_config, create_time, update_time,
    deleted, creator, updater
) VALUES
    ('$channelAdminA', '$tenantA', '$hostA-admin', 'ADMIN_WEB_HOST', '$hostA', NULL,
     NULL, 0, false, '{}', now(), now(), 0, 'qa-seed', 'qa-seed'),
    ('$channelAdminB', '$tenantB', '$hostB-admin', 'ADMIN_WEB_HOST', '$hostB', NULL,
     NULL, 0, false, '{}', now(), now(), 0, 'qa-seed', 'qa-seed'),
    ('$channelMemberA', '$tenantA', '$hostA-member', 'MEMBER_WEB_HOST', '$hostA', NULL,
     NULL, 0, false, '{}', now(), now(), 0, 'qa-seed', 'qa-seed'),
    ('$channelMemberB', '$tenantB', '$hostB-member', 'MEMBER_WEB_HOST', '$hostB', NULL,
     NULL, 0, false, '{}', now(), now(), 0, 'qa-seed', 'qa-seed');

INSERT INTO system_tenant_channel_auth (
    id, tenant_id, channel_id, auth_method, provider_code, social_client_id,
    enabled, sort, method_config, create_time, update_time, deleted, creator, updater
) VALUES
    ('qa_auth_admin_a', '$tenantA', '$channelAdminA', 'PASSWORD', 'PLATFORM', NULL, true, 0, NULL, now(), now(), 0, 'qa-seed', 'qa-seed'),
    ('qa_auth_admin_b', '$tenantB', '$channelAdminB', 'PASSWORD', 'PLATFORM', NULL, true, 0, NULL, now(), now(), 0, 'qa-seed', 'qa-seed'),
    ('qa_auth_member_a', '$tenantA', '$channelMemberA', 'PASSWORD', 'PLATFORM', NULL, true, 0, NULL, now(), now(), 0, 'qa-seed', 'qa-seed'),
    ('qa_auth_member_b', '$tenantB', '$channelMemberB', 'PASSWORD', 'PLATFORM', NULL, true, 0, NULL, now(), now(), 0, 'qa-seed', 'qa-seed'),
    ('qa_auth_admin_a_email', '$tenantA', '$channelAdminA', 'EMAIL_CODE', 'PLATFORM', NULL, true, 1, NULL, now(), now(), 0, 'qa-seed', 'qa-seed'),
    ('qa_auth_admin_b_email', '$tenantB', '$channelAdminB', 'EMAIL_CODE', 'PLATFORM', NULL, true, 1, NULL, now(), now(), 0, 'qa-seed', 'qa-seed'),
    ('qa_auth_member_a_email', '$tenantA', '$channelMemberA', 'EMAIL_CODE', 'PLATFORM', NULL, true, 1, NULL, now(), now(), 0, 'qa-seed', 'qa-seed'),
    ('qa_auth_member_b_email', '$tenantB', '$channelMemberB', 'EMAIL_CODE', 'PLATFORM', NULL, true, 1, NULL, now(), now(), 0, 'qa-seed', 'qa-seed');

COMMIT;
"@

Invoke-Psql $cleanupSql
Invoke-Psql $seedSql
Invoke-Psql @"
INSERT INTO system_email_code (
    id, email, code_hash, scene, create_ip, today_index, used,
    creator, create_time, updater, update_time, deleted, tenant_id
) VALUES (
    '$expiredEmailCodeId',
    '$expiredEmailCodeEmail',
    'eeee8ead6d0580d43bdfa03a93e15ee14bdfc98f15269f74b25d6fa9986cfd83',
    11,
    '127.0.0.1',
    1,
    false,
    'qa-seed',
    now() - interval '10 minutes',
    'qa-seed',
    now() - interval '10 minutes',
    0,
    '$tenantA'
);

INSERT INTO system_email_code (
    id, email, code_hash, scene, create_ip, today_index, used,
    creator, create_time, updater, update_time, deleted, tenant_id
) VALUES (
    '$loginEmailCodeId',
    '$loginEmailCodeEmail',
    -- sha256("qa-email-login@example.com|11|654321")
    '5d2ef1e9f54c35815399735e67f51b4508aae84ceaf55813f2ce6ddaa8c4baab',
    11,
    '127.0.0.1',
    1,
    false,
    'qa-seed',
    now(),
    'qa-seed',
    now(),
    0,
    '$tenantA'
);

INSERT INTO system_email_code (
    id, email, code_hash, scene, create_ip, today_index, used,
    creator, create_time, updater, update_time, deleted, tenant_id
) VALUES (
    '$resetEmailCodeId',
    '$loginEmailCodeEmail',
    -- sha256("qa-email-login@example.com|13|654321")
    '96dfc0aff2ae4b406dc9a0f6c4c9e359248c7bb395f66a31c87e3cdf1376e20e',
    13,
    '127.0.0.1',
    1,
    false,
    'qa-seed',
    now(),
    'qa-seed',
    now(),
    0,
    '$tenantA'
);
"@

# QA 使用固定 ID 保证可重复初始化，但权限服务会缓存 userId → roleIds。
# 重建角色菜单后必须清掉对应缓存，否则上一轮夹具的旧权限会继续生效。
Clear-QaPermissionCache

[pscustomobject]@{
    loginName = $LoginName
    passwordDigest = $digest
    tenantA = $tenantA
    tenantB = $tenantB
    hostA = $hostA
    hostB = $hostB
    memberA = $memberA
    memberB = $memberB
    adminA = $adminA
    adminB = $adminB
} | ConvertTo-Json -Depth 3
