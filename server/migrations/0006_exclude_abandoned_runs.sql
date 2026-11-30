-- 중단 판(ABANDON)과 0웨이브 미완 판을 공개 순위 집계에서 제외하고 기존 standings를 다시 계산한다.
DROP TRIGGER completed_runs_standings;
DROP VIEW honor_standings_from_runs;

CREATE VIEW honor_standings_from_runs AS
WITH expanded AS (
  SELECT CASE w.weekly WHEN 0 THEN 'all' ELSE 'week:' || r.week_key END AS period, r.*
    FROM completed_runs r CROSS JOIN (SELECT 0 AS weekly UNION ALL SELECT 1) w
   WHERE r.verification_level = 'question_regraded_combat_bounded'
     AND r.completed_wave >= 1
     AND r.end_reason <> 'ABANDON'
), grouped AS (
  SELECT *, row_number() OVER (bucket ORDER BY received_at DESC, run_id DESC) AS pick,
         sum(honor_pt) OVER bucket AS val, count(*) OVER bucket AS secondary
    FROM expanded
  WINDOW bucket AS (PARTITION BY period, grade, bank_version, balance_version, map_id, player_hash, school_code, school_name)
)
SELECT 'honor_points' AS kind, period, grade, '*' AS difficulty, bank_version, balance_version, map_id, player_hash,
       nickname, val, secondary, 0 AS correct, received_at AS achieved_at, run_id, school_code, school_name,
       json_array(school_code, school_name) AS school_bucket
  FROM grouped WHERE pick = 1;

CREATE TRIGGER completed_runs_standings AFTER INSERT ON completed_runs
WHEN NEW.verification_level = 'question_regraded_combat_bounded'
 AND NEW.completed_wave >= 1
 AND NEW.end_reason <> 'ABANDON'
BEGIN
  INSERT INTO standings (kind, period, grade, difficulty, bank_version, balance_version, map_id, player_hash,
                         nickname, val, secondary, correct, achieved_at, run_id, school_code, school_name)
  SELECT k.kind, p.period, NEW.grade, NEW.difficulty, NEW.bank_version, NEW.balance_version, NEW.map_id, NEW.player_hash,
         NEW.nickname, CASE k.kind WHEN 'single_score' THEN NEW.pt ELSE NEW.completed_wave END,
         CASE k.kind WHEN 'single_score' THEN NEW.completed_wave ELSE NEW.pt END,
         NEW.correct, NEW.received_at, NEW.run_id, NEW.school_code, NEW.school_name
    FROM (SELECT 'single_score' AS kind UNION ALL SELECT 'best_wave') k
   CROSS JOIN (SELECT 'all' AS period UNION ALL SELECT 'week:' || NEW.week_key) p
   WHERE true
  ON CONFLICT DO UPDATE SET
    nickname = excluded.nickname, val = excluded.val, secondary = excluded.secondary, correct = excluded.correct,
    achieved_at = excluded.achieved_at, run_id = excluded.run_id, school_code = excluded.school_code, school_name = excluded.school_name
  WHERE (excluded.val, excluded.secondary, excluded.correct) > (standings.val, standings.secondary, standings.correct)
     OR ((excluded.val, excluded.secondary, excluded.correct) = (standings.val, standings.secondary, standings.correct)
         AND excluded.achieved_at < standings.achieved_at);

  INSERT INTO standings (kind, period, grade, difficulty, bank_version, balance_version, map_id, player_hash,
                         nickname, val, secondary, correct, achieved_at, run_id, school_code, school_name, school_bucket)
  SELECT 'honor_points', p.period, NEW.grade, '*', NEW.bank_version, NEW.balance_version, NEW.map_id, NEW.player_hash,
         NEW.nickname, NEW.honor_pt, 1, 0, NEW.received_at, NEW.run_id, NEW.school_code, NEW.school_name,
         json_array(NEW.school_code, NEW.school_name)
    FROM (SELECT 'all' AS period UNION ALL SELECT 'week:' || NEW.week_key) p
   WHERE true
  ON CONFLICT DO UPDATE SET
    val = standings.val + excluded.val, secondary = standings.secondary + 1,
    nickname = CASE WHEN (excluded.achieved_at, excluded.run_id) > (standings.achieved_at, standings.run_id)
                    THEN excluded.nickname ELSE standings.nickname END,
    run_id = CASE WHEN (excluded.achieved_at, excluded.run_id) > (standings.achieved_at, standings.run_id)
                  THEN excluded.run_id ELSE standings.run_id END,
    achieved_at = max(standings.achieved_at, excluded.achieved_at);
END;

DELETE FROM standings;

WITH expanded AS (
  SELECT CASE w.weekly WHEN 0 THEN 'all' ELSE 'week:' || r.week_key END AS period, r.*
    FROM completed_runs r CROSS JOIN (SELECT 0 AS weekly UNION ALL SELECT 1) w
   WHERE r.verification_level = 'question_regraded_combat_bounded'
     AND r.completed_wave >= 1
     AND r.end_reason <> 'ABANDON'
), candidates AS (
  SELECT k.kind, e.period, e.grade, e.difficulty, e.bank_version, e.balance_version, e.map_id, e.player_hash, e.nickname,
         CASE k.kind WHEN 'single_score' THEN e.pt ELSE e.completed_wave END AS val,
         CASE k.kind WHEN 'single_score' THEN e.completed_wave ELSE e.pt END AS secondary,
         e.correct, e.received_at AS achieved_at, e.run_id, e.school_code, e.school_name
    FROM expanded e CROSS JOIN (SELECT 'single_score' AS kind UNION ALL SELECT 'best_wave') k
), ranked AS (
  SELECT *, row_number() OVER (
           PARTITION BY kind, period, grade, difficulty, bank_version, balance_version, map_id, player_hash
           ORDER BY val DESC, secondary DESC, correct DESC, achieved_at ASC) AS pick
    FROM candidates
)
INSERT INTO standings (kind, period, grade, difficulty, bank_version, balance_version, map_id, player_hash, nickname, val, secondary, correct, achieved_at, run_id, school_code, school_name)
SELECT kind, period, grade, difficulty, bank_version, balance_version, map_id, player_hash, nickname, val, secondary, correct, achieved_at, run_id, school_code, school_name
  FROM ranked WHERE pick = 1;

INSERT INTO standings (kind, period, grade, difficulty, bank_version, balance_version, map_id, player_hash,
                       nickname, val, secondary, correct, achieved_at, run_id, school_code, school_name, school_bucket)
SELECT * FROM honor_standings_from_runs;
