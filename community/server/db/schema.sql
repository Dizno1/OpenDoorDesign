-- Open Door Design Community - SQLite schema.
CREATE TABLE IF NOT EXISTS community_members (id TEXT PRIMARY KEY,first_name TEXT NOT NULL,last_name TEXT NOT NULL,email TEXT NOT NULL,email_normalized TEXT NOT NULL,about_you TEXT,status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','unsubscribed','deleted','blocked')),source TEXT NOT NULL DEFAULT 'website_community_registration',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_community_members_email_normalized ON community_members (email_normalized);
CREATE TABLE IF NOT EXISTS interests (id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,label TEXT NOT NULL,is_active INTEGER NOT NULL DEFAULT 1,display_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS community_member_interests (community_member_id TEXT NOT NULL REFERENCES community_members (id),interest_id TEXT NOT NULL REFERENCES interests (id),created_at TEXT NOT NULL,PRIMARY KEY (community_member_id,interest_id));
CREATE TABLE IF NOT EXISTS accessibility_perspectives (id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,label TEXT NOT NULL,is_active INTEGER NOT NULL DEFAULT 1,display_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS community_member_accessibility_perspectives (community_member_id TEXT NOT NULL REFERENCES community_members (id),accessibility_perspective_id TEXT NOT NULL REFERENCES accessibility_perspectives (id),created_at TEXT NOT NULL,PRIMARY KEY (community_member_id,accessibility_perspective_id));
CREATE TABLE IF NOT EXISTS participation_preferences (id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,label TEXT NOT NULL,is_active INTEGER NOT NULL DEFAULT 1,display_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS community_member_participation_preferences (community_member_id TEXT NOT NULL REFERENCES community_members (id),participation_preference_id TEXT NOT NULL REFERENCES participation_preferences (id),created_at TEXT NOT NULL,PRIMARY KEY (community_member_id,participation_preference_id));
CREATE TABLE IF NOT EXISTS consent_records (id TEXT PRIMARY KEY,community_member_id TEXT NOT NULL REFERENCES community_members (id),consent_type TEXT NOT NULL DEFAULT 'community_privacy_notice',notice_version TEXT NOT NULL,consent_status TEXT NOT NULL CHECK (consent_status IN ('granted','withdrawn')),recorded_at TEXT NOT NULL,source TEXT NOT NULL DEFAULT 'website_community_registration',request_identifier TEXT);
CREATE TABLE IF NOT EXISTS directory_participation_records (id TEXT PRIMARY KEY,community_member_id TEXT NOT NULL REFERENCES community_members (id),participation_choice TEXT NOT NULL CHECK (participation_choice IN ('yes','no')),notice_version TEXT NOT NULL,recorded_at TEXT NOT NULL,source TEXT NOT NULL DEFAULT 'website_community_registration');
CREATE INDEX IF NOT EXISTS idx_directory_participation_member ON directory_participation_records (community_member_id,recorded_at);
-- Public Open Door Directory profile settings.
-- Member identity and biography remain in community_members.
CREATE TABLE IF NOT EXISTS community_directory_profiles (
  community_member_id TEXT PRIMARY KEY REFERENCES community_members (id),
  headline TEXT,
  location TEXT,
  website_url TEXT,
  show_email INTEGER NOT NULL DEFAULT 0 CHECK (show_email IN (0,1)),
  show_biography INTEGER NOT NULL DEFAULT 1 CHECK (show_biography IN (0,1)),
  is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_community_directory_profiles_published
ON community_directory_profiles (is_published);
CREATE TABLE IF NOT EXISTS email_verifications (id TEXT PRIMARY KEY,community_member_id TEXT NOT NULL REFERENCES community_members (id),token_hash TEXT NOT NULL,expires_at TEXT NOT NULL,verified_at TEXT,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS registration_events (id TEXT PRIMARY KEY,community_member_id TEXT,event_type TEXT NOT NULL,result TEXT NOT NULL,created_at TEXT NOT NULL,correlation_id TEXT NOT NULL);
INSERT OR IGNORE INTO interests (id,code,label,is_active,display_order) VALUES ('int-01','accessibility_education','Accessibility education',1,1),('int-02','accessibility_engineering','Accessibility engineering',1,2),('int-03','screen_reader_testing','Screen reader testing',1,3),('int-04','document_accessibility','Document accessibility',1,4),('int-05','web_and_mobile_accessibility','Web and mobile accessibility',1,5),('int-06','media_accessibility','Media accessibility',1,6),('int-07','artificial_intelligence','Artificial intelligence',1,7),('int-08','research_and_collaboration','Research and collaboration',1,8);
INSERT OR IGNORE INTO accessibility_perspectives (id,code,label,is_active,display_order) VALUES ('perspective-01','screen_reader_user','Screen reader user',1,1),('perspective-02','keyboard_first_user','Keyboard-first user',1,2),('perspective-03','low_vision_or_magnification_user','Low vision or magnification user',1,3),('perspective-04','voice_input_user','Voice input user',1,4),('perspective-05','deaf_or_hard_of_hearing','Deaf or hard of hearing',1,5),('perspective-06','cognitive_accessibility','Cognitive accessibility',1,6),('perspective-07','accessibility_professional','Accessibility professional',1,7),('perspective-08','developer_or_designer_learning_accessibility','Developer or designer learning accessibility',1,8),('perspective-09','prefer_not_to_say','Prefer not to say',1,9);
INSERT OR IGNORE INTO participation_preferences (id,code,label,is_active,display_order) VALUES ('participation-01','learn_through_the_academy','Learn through the Academy',1,1),('participation-02','test_innovation_lab_projects','Test Innovation Lab projects',1,2),('participation-03','share_accessibility_feedback','Share accessibility feedback',1,3),('participation-04','join_research_studies','Join research studies',1,4),('participation-05','volunteer','Volunteer',1,5),('participation-06','explore_partnerships','Explore partnerships',1,6),('participation-07','receive_project_updates','Receive project updates',1,7);
-- Member Access V1: short-lived, single-use email sign-in tokens.
-- Only a cryptographic hash of the token is stored. The raw token exists
-- only in the sign-in link sent to the member.
CREATE TABLE IF NOT EXISTS member_sign_in_tokens (
  id TEXT PRIMARY KEY,
  community_member_id TEXT NOT NULL REFERENCES community_members (id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_member_sign_in_tokens_member
  ON member_sign_in_tokens (community_member_id);

CREATE INDEX IF NOT EXISTS idx_member_sign_in_tokens_expires
  ON member_sign_in_tokens (expires_at);

-- Authenticated Community Dashboard sessions.
-- The browser receives the raw session token; only its hash is stored here.
CREATE TABLE IF NOT EXISTS member_sessions (
  id TEXT PRIMARY KEY,
  community_member_id TEXT NOT NULL REFERENCES community_members (id),
  session_token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_member_sessions_member
  ON member_sessions (community_member_id);

CREATE INDEX IF NOT EXISTS idx_member_sessions_expires
  ON member_sessions (expires_at);
-- Community bulletin board. Posts are visible to signed-in members.
CREATE TABLE IF NOT EXISTS community_bulletin_posts (
  id TEXT PRIMARY KEY,
  community_member_id TEXT NOT NULL REFERENCES community_members (id),
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0,1))
);
CREATE INDEX IF NOT EXISTS idx_community_bulletin_posts_created
  ON community_bulletin_posts (created_at DESC);

-- Privacy-conscious aggregate visit counting. No IP address or user agent is stored.
CREATE TABLE IF NOT EXISTS community_page_visits (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  community_member_id TEXT REFERENCES community_members (id),
  visited_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_community_page_visits_path_date
  ON community_page_visits (path, visited_at);

-- Bulletin Board replies and member notifications.
CREATE TABLE IF NOT EXISTS community_bulletin_replies (
  id TEXT PRIMARY KEY,
  bulletin_post_id TEXT NOT NULL REFERENCES community_bulletin_posts (id),
  community_member_id TEXT NOT NULL REFERENCES community_members (id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL DEFAULT 0 CHECK (is_deleted IN (0,1))
);
CREATE INDEX IF NOT EXISTS idx_community_bulletin_replies_post
  ON community_bulletin_replies (bulletin_post_id, created_at);

CREATE TABLE IF NOT EXISTS community_bulletin_follows (
  bulletin_post_id TEXT NOT NULL REFERENCES community_bulletin_posts (id),
  community_member_id TEXT NOT NULL REFERENCES community_members (id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (bulletin_post_id, community_member_id)
);
CREATE INDEX IF NOT EXISTS idx_community_bulletin_follows_member
  ON community_bulletin_follows (community_member_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_notification_preferences (
  community_member_id TEXT PRIMARY KEY REFERENCES community_members (id),
  dashboard_enabled INTEGER NOT NULL DEFAULT 1 CHECK (dashboard_enabled IN (0,1)),
  email_replies_enabled INTEGER NOT NULL DEFAULT 1 CHECK (email_replies_enabled IN (0,1)),
  sms_replies_enabled INTEGER NOT NULL DEFAULT 0 CHECK (sms_replies_enabled IN (0,1)),
  sms_phone TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS community_notifications (
  id TEXT PRIMARY KEY,
  community_member_id TEXT NOT NULL REFERENCES community_members (id),
  notification_type TEXT NOT NULL,
  bulletin_post_id TEXT REFERENCES community_bulletin_posts (id),
  bulletin_reply_id TEXT REFERENCES community_bulletin_replies (id),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_community_notifications_member
  ON community_notifications (community_member_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS pending_registration_verifications (token_hash TEXT PRIMARY KEY, email_normalized TEXT NOT NULL UNIQUE, payload TEXT NOT NULL, expires_at INTEGER NOT NULL);
