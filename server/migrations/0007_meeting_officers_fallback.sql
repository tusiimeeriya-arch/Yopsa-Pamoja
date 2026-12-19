-- 0007_meeting_officers_fallback.sql — R-ME-1, second step. Where no dated
-- leadership record covers the meeting date (a scheduled future meeting, or a
-- group whose leadership ended), record the group's current leadership instead
-- of leaving the meeting without officers. New meetings use the same fallback
-- in the scheduling route.

UPDATE meetings m
   SET secretary_person_id = (
         SELECT l.person_id FROM leaderships l
          WHERE l.group_id = m.group_id AND l.position = 'secretary'
            AND l.effective_from <= current_date AND (l.effective_to IS NULL OR l.effective_to >= current_date)
          ORDER BY l.effective_from DESC LIMIT 1)
 WHERE m.secretary_person_id IS NULL;

UPDATE meetings m
   SET chairperson_person_id = (
         SELECT l.person_id FROM leaderships l
          WHERE l.group_id = m.group_id AND l.position = 'chairperson'
            AND l.effective_from <= current_date AND (l.effective_to IS NULL OR l.effective_to >= current_date)
          ORDER BY l.effective_from DESC LIMIT 1)
 WHERE m.chairperson_person_id IS NULL;
