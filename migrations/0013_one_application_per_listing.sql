-- One active tracker entry per person and listing, also after an administrator merges two listings.
-- Older duplicates stay in the tracker with everything written in them, no longer tied to the listing.
UPDATE applications SET opportunity_id = NULL
  WHERE opportunity_id IS NOT NULL AND deleted_at IS NULL AND EXISTS (
    SELECT 1 FROM applications b WHERE b.user_id = applications.user_id AND b.opportunity_id = applications.opportunity_id
      AND b.deleted_at IS NULL AND (b.updated_at > applications.updated_at OR (b.updated_at = applications.updated_at AND b.id > applications.id)));
CREATE UNIQUE INDEX idx_applications_one_per_listing ON applications (user_id, opportunity_id)
  WHERE opportunity_id IS NOT NULL AND deleted_at IS NULL;

-- Nothing can be added to an account once it has been deleted, even by a request that was already on its way.
CREATE TRIGGER closed_account_sessions BEFORE INSERT ON sessions WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_password_resets BEFORE INSERT ON password_resets WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_user_identities BEFORE INSERT ON user_identities WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_profiles BEFORE INSERT ON profiles WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_documents BEFORE INSERT ON documents WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_cvs BEFORE INSERT ON cvs WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_cover_letters BEFORE INSERT ON cover_letters WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_applications BEFORE INSERT ON applications WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_user_opportunity BEFORE INSERT ON user_opportunity WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_matches BEFORE INSERT ON matches WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_notifications BEFORE INSERT ON notifications WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_notification_prefs BEFORE INSERT ON notification_prefs WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_push_subscriptions BEFORE INSERT ON push_subscriptions WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_usage_counters BEFORE INSERT ON usage_counters WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER closed_account_contact_messages BEFORE INSERT ON contact_messages WHEN (SELECT status FROM users WHERE id = NEW.user_id) = 'deleted' BEGIN SELECT RAISE(IGNORE); END;
