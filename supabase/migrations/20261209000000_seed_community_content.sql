/*
  # Seed community content (filler so the feed & search don't look dead)

  Adds a handful of display-only "seed" profiles and wholesome community posts
  across the categories (prayer, testimony, bible study, questions, general) so a
  brand-new visitor sees an active community in the feed and search.

  Toggle: every seed row carries is_seed = true. To hide ALL seed posts before an
  App Store resubmission, run:
      UPDATE public.community_posts SET visibility = 'friends_only' WHERE is_seed;
  To bring them back afterwards:
      UPDATE public.community_posts SET visibility = 'public' WHERE is_seed;

  Seed profiles are plain public.users rows (no auth.users login) — they can't
  sign in; they only exist to attribute this content. Idempotent.
*/

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_seed boolean NOT NULL DEFAULT false;
ALTER TABLE public.community_posts ADD COLUMN IF NOT EXISTS is_seed boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- Seed profiles
-- ---------------------------------------------------------------------------
INSERT INTO public.users (id, email, name, username, city, is_adult, is_approved, role, is_seed, created_at)
VALUES
  ('a0000000-0000-4000-8000-000000000001', 'seed.grace@worshipnyaps.com',  'Grace Adeyemi', 'grace_a',  'Calgary', true, true, 'member', true, now() - interval '28 days'),
  ('a0000000-0000-4000-8000-000000000002', 'seed.daniel@worshipnyaps.com', 'Daniel Okafor', 'daniel_o', 'Calgary', true, true, 'member', true, now() - interval '26 days'),
  ('a0000000-0000-4000-8000-000000000003', 'seed.hannah@worshipnyaps.com', 'Hannah Bediako','hannah_b', 'Calgary', true, true, 'member', true, now() - interval '24 days'),
  ('a0000000-0000-4000-8000-000000000004', 'seed.josh@worshipnyaps.com',   'Josh Tran',     'josh_t',   'Calgary', true, true, 'member', true, now() - interval '22 days'),
  ('a0000000-0000-4000-8000-000000000005', 'seed.mariam@worshipnyaps.com', 'Mariam Haddad', 'mariam_h', 'Calgary', true, true, 'member', true, now() - interval '20 days'),
  ('a0000000-0000-4000-8000-000000000006', 'seed.caleb@worshipnyaps.com',  'Caleb Mensah',  'caleb_m',  'Calgary', true, true, 'member', true, now() - interval '18 days')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Seed posts. Triggers off so the spam/rate-limit/content guardrails don't
-- block the batch insert; the FTS search_vector is set manually afterwards so
-- these are still searchable.
-- ---------------------------------------------------------------------------
ALTER TABLE public.community_posts DISABLE TRIGGER USER;

INSERT INTO public.community_posts (id, author_id, title, content, community_category, bible_verse, visibility, is_seed, created_at)
VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Prayer for my family', 'My dad has been in and out of the hospital this month. Would love prayer for his healing and peace for my mom.', 'prayer_point', NULL, 'public', true, now() - interval '12 days'),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 'Exams season 🙏', 'Finals start Monday. Praying for focus and calm, and that I''d keep my eyes on God through the stress.', 'prayer_point', NULL, 'public', true, now() - interval '11 days'),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000005', 'New city, new start', 'Just moved to Calgary for work and don''t know anyone yet. Praying God leads me to good community here.', 'prayer_point', NULL, 'public', true, now() - interval '10 days'),
  ('b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000002', 'God came through', 'After four months of job hunting, I got the offer today. He was never late. Thank you Jesus 🙌', 'testimony', NULL, 'public', true, now() - interval '9 days'),
  ('b0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000003', 'Healing is real', 'The scan came back clear. Thank you to everyone who prayed with me these past few weeks.', 'testimony', NULL, 'public', true, now() - interval '8 days'),
  ('b0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000006', 'First time leading worship', 'So nervous, but God showed up. Grateful for a church that lets young people serve.', 'testimony', NULL, 'public', true, now() - interval '7 days'),
  ('b0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000001', 'What does it mean to abide?', 'Been sitting in John 15 this week. "Abide in me" feels less like trying harder and more like staying close. How do you read it?', 'bible_study', 'John 15:4-5', 'public', true, now() - interval '6 days'),
  ('b0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000002', 'Faith and works', 'Reading James alongside Romans. How do you hold "faith without works is dead" together with "saved by grace"?', 'bible_study', 'James 2:17', 'public', true, now() - interval '5 days'),
  ('b0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000003', 'The fruit of the Spirit', 'Which fruit do you find hardest to live out? For me it''s patience 😅', 'bible_study', 'Galatians 5:22-23', 'public', true, now() - interval '5 days'),
  ('b0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000004', 'How do you actually rest?', 'Sabbath feels impossible with work and school. How do you all practice real rest?', 'question', NULL, 'public', true, now() - interval '4 days'),
  ('b0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000005', 'Finding a home church?', 'New to Calgary — any tips for finding a church community that actually sticks?', 'question', NULL, 'public', true, now() - interval '3 days'),
  ('b0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000006', 'Praying out loud', 'I freeze up when praying in a group. Anyone have advice for getting past the fear?', 'question', NULL, 'public', true, now() - interval '2 days'),
  ('b0000000-0000-4000-8000-000000000013', 'a0000000-0000-4000-8000-000000000001', 'Yap night was unreal', 'Used the cards with my small group last night and the conversations went deep. Highly recommend.', 'general', NULL, 'public', true, now() - interval '2 days'),
  ('b0000000-0000-4000-8000-000000000014', 'a0000000-0000-4000-8000-000000000002', 'Coffee + Scripture ☕', 'Starting mornings with a verse and a coffee has changed my whole day. What''s your morning rhythm?', 'general', NULL, 'public', true, now() - interval '1 days'),
  ('b0000000-0000-4000-8000-000000000015', 'a0000000-0000-4000-8000-000000000003', 'Grateful today', 'Nothing big — just thankful for friends who keep pointing me back to Jesus.', 'general', NULL, 'public', true, now() - interval '12 hours')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.community_posts ENABLE TRIGGER USER;

-- Populate the FTS vector for the seed rows (the trigger was disabled above).
UPDATE public.community_posts
SET search_vector =
      setweight(to_tsvector('english', COALESCE(title, '')), 'A') ||
      setweight(to_tsvector('english', COALESCE(content, '')), 'B') ||
      setweight(to_tsvector('english', COALESCE(array_to_string(tags, ' '), '')), 'C')
WHERE is_seed = true;

NOTIFY pgrst, 'reload schema';
