-- 0006_meeting_officers_backfill.sql — R-ME-1 for meetings recorded before the
-- field existed. The meeting's secretary and chairperson defaulted to the
-- group's leadership on the meeting date; this fills that in for history so the
-- stored record is real, not blank. New meetings set it at scheduling time.

UPDATE meetings m
   SET secretary_person_id = COALESCE(m.secretary_person_id, (
         SELECT l.person_id FROM leaderships l
          WHERE l.group_id = m.group_id AND l.position = 'secretary'
            AND l.effective_from <= m.scheduled_for::date
            AND (l.effective_to IS NULL OR l.effective_to >= m.scheduled_for::date)
          ORDER BY l.effective_from DESC LIMIT 1))
 WHERE m.secretary_person_id IS NULL;

UPDATE meetings m
   SET chairperson_person_id = COALESCE(m.chairperson_person_id, (
         SELECT l.person_id FROM leaderships l
          WHERE l.group_id = m.group_id AND l.position = 'chairperson'
            AND l.effective_from <= m.scheduled_for::date
            AND (l.effective_to IS NULL OR l.effective_to >= m.scheduled_for::date)
          ORDER BY l.effective_from DESC LIMIT 1))
 WHERE m.chairperson_person_id IS NULL;
