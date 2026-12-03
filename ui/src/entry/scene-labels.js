// Human titles for the thirty entry plates. Kept separate from scene-assets
// so image paths and copy can change independently; unknown ids fall back to
// the scene id so a newly added plate never renders an empty caption.
export const SCENE_LABELS = {
  'clannad-group': '放学以后',
  'clannad-road': '樱花坡道',
  'sunset-smile': '黄昏的笑',
  'hero-sakura': '樱花树下',
  'clannad-stream': '溪水边',
  'clannad-trio': '三人行',
  'clannad-fly': '起飞',
  'pink-spring': '春日粉樱',
  'clannad-new-group': '新的同伴',
  'clannad-kitchen': '厨房的午后',
  'clannad-sweets': '甜点时间',
  'clannad-tennis': '网球社',
  'clannad-garden': '庭院',
  'clannad-afterstory': 'AFTER STORY',
  'clannad-sakura-walk': '樱花散步',
  'nagisa-snow': '雪中的渚',
  'clannad-keyart': '主视觉',
  'tomoyo-kick': '智代的踢球',
  'tomoyo-blossom': '智代与花',
  'clannad-classroom': '教室',
  'clannad-trio-hd': '三人组',
  'kyou-nagisa-dango': '杏与渚',
  'clannad-birthday': '生日',
  'nagisa-dango-sky': '团子天空',
  'nagisa-tomoya': '渚与朋也',
  'tokiwokizamu-uta': '時を刻む唄',
  'tomoyo-beach': '海边',
  'tomoyo-portrait': '智代肖像',
  'tomoyo-fence': '围栏边',
  'mei-frame': '芽衣'
};

export const labelFor = scene => SCENE_LABELS[scene?.id] || scene?.id || '';
