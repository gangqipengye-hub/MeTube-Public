// Cinematic entry scene catalogue.
// Image paths follow the app.js base convention so they resolve whether the
// page is served at / or under a sub-path such as /yingku/.
const base = (typeof location !== 'undefined' && location.pathname ? location.pathname : '')
  .replace(/(?:static\/index\.html)?\/?$/, '')
  .replace(/\/$/, '');

const asset = file => `${base}/static/images/metube/${file}`;
// Desktop plates are 2880x1620 HD masters; the hd cache key forces browsers to
// refetch them after the originals were upscaled. Mobile keeps the originals.
const plate = file => `${base}/static/images/metube/entry/${file}?v=hd1`;

export const HEADLINE = {
  title: '你的视频库，就在本机。',
  subtitle: '登录后查看自己的视频、收藏和播放记录。'
};

// All thirty supplied artworks rotate on the entry page. Each scene carries a
// 16:9 desktop plate and the original image for phones.
export const SCENES = [
  {
    id: 'clannad-group',
    desktop: plate('clannad-group.jpg'),
    desktopPosition: '55% 32%',
    mobile: asset('clannad-group.jpg'),
    mobilePosition: '55% 34%'
  },
  {
    id: 'clannad-road',
    desktop: plate('clannad-road.jpg'),
    desktopPosition: '50% 35%',
    mobile: asset('clannad-road.jpg'),
    mobilePosition: '50% 35%'
  },
  {
    id: 'sunset-smile',
    desktop: plate('sunset-smile.jpg'),
    desktopPosition: '55% 35%',
    mobile: asset('sunset-smile.jpg'),
    mobilePosition: '55% 35%'
  },
  {
    id: 'hero-sakura',
    desktop: plate('hero-sakura.jpg'),
    desktopPosition: '65% 38%',
    mobile: asset('hero-sakura.jpg'),
    mobilePosition: '65% 38%'
  },
  {
    id: 'clannad-stream',
    desktop: plate('clannad-stream.jpg'),
    desktopPosition: '50% 26%',
    mobile: asset('clannad-stream.jpg'),
    mobilePosition: '50% 20%'
  },
  {
    id: 'clannad-trio',
    desktop: plate('clannad-trio.jpg'),
    desktopPosition: '50% 24%',
    mobile: asset('clannad-trio.jpg'),
    mobilePosition: '50% 22%'
  },
  {
    id: 'clannad-fly',
    desktop: plate('clannad-fly.jpg'),
    desktopPosition: '50% 30%',
    mobile: asset('clannad-fly.jpg'),
    mobilePosition: '50% 31%'
  },
  {
    id: 'pink-spring',
    desktop: plate('pink-spring.jpg'),
    desktopPosition: '62% 28%',
    mobile: asset('pink-spring.jpg'),
    mobilePosition: '70% 27%'
  },
  {
    id: 'clannad-new-group',
    desktop: plate('clannad-new-group.jpg'),
    desktopPosition: '50% 34%',
    mobile: asset('clannad-new-group.jpg'),
    mobilePosition: '50% 40%'
  },
  {
    id: 'clannad-kitchen',
    desktop: plate('clannad-kitchen.jpg'),
    desktopPosition: '58% 30%',
    mobile: asset('clannad-kitchen.jpg'),
    mobilePosition: '62% 35%'
  },
  {
    id: 'clannad-sweets',
    desktop: plate('clannad-sweets.jpg'),
    desktopPosition: '50% 42%',
    mobile: asset('clannad-sweets.jpg'),
    mobilePosition: '50% 48%'
  },
  {
    id: 'clannad-tennis',
    desktop: plate('clannad-tennis.jpg'),
    desktopPosition: '55% 38%',
    mobile: asset('clannad-tennis.jpg'),
    mobilePosition: '55% 40%'
  },
  {
    id: 'clannad-garden',
    desktop: plate('clannad-garden.jpg'),
    desktopPosition: '50% 42%',
    mobile: asset('clannad-garden.jpg'),
    mobilePosition: '50% 50%'
  },
  {
    id: 'clannad-afterstory',
    desktop: plate('clannad-afterstory.jpg'),
    desktopPosition: '52% 34%',
    mobile: asset('clannad-afterstory.jpg'),
    mobilePosition: '52% 40%'
  },
  {
    id: 'clannad-sakura-walk',
    desktop: plate('clannad-sakura-walk.jpg'),
    desktopPosition: '50% 38%',
    mobile: asset('clannad-sakura-walk.jpg'),
    mobilePosition: '50% 42%'
  },
  {
    id: 'nagisa-snow',
    desktop: plate('nagisa-snow.jpg'),
    desktopPosition: '50% 35%',
    mobile: asset('nagisa-snow.jpg'),
    mobilePosition: '50% 35%'
  },
  {
    id: 'clannad-keyart',
    desktop: plate('clannad-keyart.jpg'),
    desktopPosition: '50% 45%',
    mobile: asset('clannad-keyart.jpg'),
    mobilePosition: '50% 45%'
  },
  {
    id: 'tomoyo-kick',
    desktop: plate('tomoyo-kick.jpg'),
    desktopPosition: '50% 35%',
    mobile: asset('tomoyo-kick.jpg'),
    mobilePosition: '50% 40%'
  },
  {
    id: 'tomoyo-blossom',
    desktop: plate('tomoyo-blossom.jpg'),
    desktopPosition: '55% 38%',
    mobile: asset('tomoyo-blossom.jpg'),
    mobilePosition: '55% 40%'
  },
  {
    id: 'clannad-classroom',
    desktop: plate('clannad-classroom.jpg'),
    desktopPosition: '50% 40%',
    mobile: asset('clannad-classroom.jpg'),
    mobilePosition: '50% 42%'
  },
  {
    id: 'clannad-trio-hd',
    desktop: plate('clannad-trio-hd.jpg'),
    desktopPosition: '50% 35%',
    mobile: asset('clannad-trio-hd.jpg'),
    mobilePosition: '50% 35%'
  },
  {
    id: 'kyou-nagisa-dango',
    desktop: plate('kyou-nagisa-dango.jpg'),
    desktopPosition: '50% 35%',
    mobile: asset('kyou-nagisa-dango.jpg'),
    mobilePosition: '50% 38%'
  },
  {
    id: 'clannad-birthday',
    desktop: plate('clannad-birthday.jpg'),
    desktopPosition: '50% 40%',
    mobile: asset('clannad-birthday.jpg'),
    mobilePosition: '50% 42%'
  },
  {
    id: 'nagisa-dango-sky',
    desktop: plate('nagisa-dango-sky.jpg'),
    desktopPosition: '50% 45%',
    mobile: asset('nagisa-dango-sky.jpg'),
    mobilePosition: '50% 45%'
  },
  {
    id: 'nagisa-tomoya',
    desktop: plate('nagisa-tomoya.jpg'),
    desktopPosition: '50% 40%',
    mobile: asset('nagisa-tomoya.jpg'),
    mobilePosition: '50% 42%'
  },
  {
    id: 'tokiwokizamu-uta',
    desktop: plate('tokiwokizamu-uta.jpg'),
    desktopPosition: '50% 50%',
    mobile: asset('tokiwokizamu-uta.jpg'),
    mobilePosition: '50% 50%'
  },
  {
    id: 'tomoyo-beach',
    desktop: plate('tomoyo-beach.jpg'),
    desktopPosition: '50% 40%',
    mobile: asset('tomoyo-beach.jpg'),
    mobilePosition: '50% 42%'
  },
  {
    id: 'tomoyo-portrait',
    desktop: plate('tomoyo-portrait.jpg'),
    desktopPosition: '50% 45%',
    mobile: asset('tomoyo-portrait.png'),
    mobilePosition: '50% 45%'
  },
  {
    id: 'tomoyo-fence',
    desktop: plate('tomoyo-fence.jpg'),
    desktopPosition: '50% 50%',
    mobile: asset('tomoyo-fence.jpg'),
    mobilePosition: '50% 50%'
  },
  {
    id: 'mei-frame',
    desktop: plate('mei-frame.jpg'),
    desktopPosition: '50% 40%',
    mobile: asset('mei-frame.jpg'),
    mobilePosition: '50% 42%'
  }
];

// Smaller derivatives generated once from the 2880 masters by
// `.tmp/entry_variants.py`: a 1920w plate for the stage/wipes and a 208w thumb
// for the film strip. Kept as a post-pass so the 30 scene literals stay one
// line per field and a missing derivative cannot break the catalogue.
for (const scene of SCENES) {
  const wide = `${base}/static/images/metube/entry/hd1920/${scene.id}.jpg?v=hd2`;
  scene.desktop1920 = wide;
  scene.desktopSrc = wide;
  scene.desktopSrcSet = `${wide} 1920w, ${scene.desktop} 2880w`;
  scene.thumb = `${base}/static/images/metube/entry/thumbs/${scene.id}.jpg?v=t1`;
}