module.exports = {
  flood:        { label: 'Flood',                  count: 7,  seconds: 6,    solo: true,  desc: 'Trop de messages en peu de temps' },
  identical:    { label: 'Messages identiques',    count: 3,  seconds: 20,   solo: true,  desc: 'Le même message répété' },
  similar:      { label: 'Messages similaires',    count: 4,  seconds: 30,   solo: false, desc: 'Messages quasi identiques' },
  chars:        { label: 'Spam de caractères',     count: 40, seconds: null, solo: true,  desc: 'Même caractère répété' },
  mentions:     { label: 'Spam de mentions',       count: 10, seconds: 20,   solo: true,  desc: 'Trop de mentions' },
  links:        { label: 'Spam de liens',          count: 5,  seconds: 20,   solo: true,  desc: 'Trop de liens' },
  multichannel: { label: 'Spam multi-salons',      count: 3,  seconds: 15,   solo: true,  desc: 'Messages dans plusieurs salons' },
  coordinated:  { label: 'Comportement coordonné', count: 4,  seconds: 20,   solo: false, desc: 'Même message par plusieurs comptes' },
  raidtext:     { label: 'Raid textuel',           count: 5,  seconds: 15,   solo: true,  desc: 'Messages en masse de comptes récents' },
};
