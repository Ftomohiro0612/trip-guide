-- Apply manually after the record-page release.
INSERT INTO public.reaction_tags (id, label, category, sort_order, tag_type) VALUES
  ('space', '宇宙・星', 'learning', 145, 'interest'),
  ('games_shopping', 'ゲーム・お買い物', 'creative', 185, 'interest'),
  ('railway', '電車・鉄道', 'vehicle', 105, 'interest'),
  ('snow_play', '雪遊び', 'active', 97, 'interest'),
  ('attraction', 'アトラクション', 'active', 98, 'interest')
ON CONFLICT (id) DO NOTHING;
