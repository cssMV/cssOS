-- 《时间帝国》xÈth —— 同一个人物, 两张脸。
-- 用已定的板子当 cover/reference, 不走 /api/actors(那条路会自己生成一张别的脸)。
-- face_prompt 严格照红线: 只写板子上的具体特征, 不写任何行业/产业标签。
INSERT INTO digital_actors (
    actor_id, name_zh, name_en, origin_type, civilization, persona, bio,
    gender, age_range, appearance_tags, voice_style, face_prompt, style_descriptor,
    cover_image, reference_images, tags,
    is_premium, cast_price_cents, license_model, visibility, source_status, curation_tier
) VALUES
(
 'act-te-xeth-human',
 'xÈth (Human Disguise)', 'xÈth (Human Disguise)', 'synthetic', 'Original',
 'The face xÈth wears on Earth. Ethan''s classmate from the same Ivy League years — cultivated, unhurried, never raises his voice, and the most reasonable man in any room. Silver-white hair, amber eyes, a smile so faint it unsettles. He is rewriting the timeline in the name of ending all suffering.',
 'One of two faces of the same character. The human disguise: used for everything on Earth. The other is act-te-xeth-mars.',
 'male', '50s',
 ARRAY['silver-white hair','amber eyes','faint smile','pale complexion','clean-shaven'],
 'calm, low, unhurried; never raises his voice',
 'a man in his late fifties, silver-white short hair, amber eyes, pale complexion, a faint almost-imperceptible smile, calm and unhurried, plain dark clothing; an original synthetic character (not a real person), consistent identity across shots',
 'cinematic, restrained, cold daylight',
 'https://cdn.cssstudio.app/timeempire/plates/face-xeth.png',
 ARRAY['https://cdn.cssstudio.app/timeempire/plates/face-xeth.png'],
 ARRAY['Empire of Time','xEth','antagonist','immortal','two-faced'],
 false, 0, 'free', 'public', 'curated', 'B'
),
(
 'act-te-xeth-mars',
 'xÈth (True Martian Form)', 'xÈth (True Martian Form)', 'synthetic', 'Original',
 'What xÈth actually is. An immortal messenger from Mars: elongated cranium ridged down the centre, ochre skin, pointed ears, eyes of solid black. Seen on Mars, and in the moment the disguise comes off.',
 'One of two faces of the same character. The true form. The human disguise is act-te-xeth-human.',
 'male', 'ageless',
 ARRAY['elongated cranium','central ridge','ochre-orange skin','pointed ears','solid black eyes','high-collared white robe'],
 'calm, low, unhurried; never raises his voice',
 'an immortal Martian envoy, elongated cranium with a central ridge running front to back, ochre-orange skin, pointed ears, large solid-black eyes, high-collared white robe; an original synthetic character, consistent identity across shots',
 'cinematic, sculptural, cold rim light',
 'https://cdn.cssstudio.app/timeempire/plates/face-xeth-mars.png',
 ARRAY['https://cdn.cssstudio.app/timeempire/plates/face-xeth-mars.png'],
 ARRAY['Empire of Time','xEth','antagonist','immortal','alien','two-faced'],
 false, 0, 'free', 'public', 'curated', 'B'
)
ON CONFLICT (actor_id) DO UPDATE SET
  name_zh=EXCLUDED.name_zh, name_en=EXCLUDED.name_en, persona=EXCLUDED.persona, bio=EXCLUDED.bio,
  gender=EXCLUDED.gender, age_range=EXCLUDED.age_range, appearance_tags=EXCLUDED.appearance_tags,
  voice_style=EXCLUDED.voice_style, face_prompt=EXCLUDED.face_prompt,
  style_descriptor=EXCLUDED.style_descriptor, cover_image=EXCLUDED.cover_image,
  reference_images=EXCLUDED.reference_images, tags=EXCLUDED.tags, updated_at=now();
