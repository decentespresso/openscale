const filters = [
  ['Spiral 350','spiral-350',350,110,22],
  ['Wave 185','wave-300',300,100,25],
  ['Origami Cone','origami-250',250,110,15],
  ['Chemex 3-Cup','chemex-390',390,195,26],
  ['Chemex for Two','chemex-780',780,180,52],
  ['V60 for Two','v60-500',500,135,30],
  ['Switch Hybrid','switch-320',320,125,20],
  ['Flash Brew','flash-335',335,127,30,165],
  ['Orea V3 Wide','orea-wide',200,135,10],
  ['Orea V3 Ice','orea-ice',160,88,18,140],
  ['Orea V3 Fine','orea-fine',200,40,12],
  ['Orea V4 Easy','orea-v4',260,145,16],
  ['Licata V60','licata-v60',300,107,18],
  ['V60 Osmotic','osmotic-dome',250,175,20],
  ['V60 Show Horse','show-horse',240,170,15],
  ['V60 Dark Roast','v60-dark',200,30,16],
  ['V60 Drip-Assist','drip-assist',300,120,19],
  ['Melodrip Clean','melodrip',240,130,15],
  ['Mugen One Pour','mugen-one',225,40,16.5],
  ['W60 Dual Filter','w60-mesh',200,130,12],
  ['Boen Switch','switch-boen',240,135,16.5],
  ['Switch on Ice','switch-ice',140,65,15,150,'after brewing'],
  ['Kyoto Flash','kyoto-flash',150,87,15,70],
  ['Kurasu Wave','wave-solo',250,125,15],
  ['Origami Wave','origami-wave',255,111,15],
  ['Hasami 101','hasami-101',240,85,15],
  ['B75 Quick Flow','b75-quick',250,105,15],
  ['FLO Light','flo-light',200,92,12],
  ['April 60-40','april-60-40',200,45,13],
  ['Torch Donut','torch-donut',200,102,18],
  ['Torch Mountain','torch-mountain',210,80,14],
  ['Lazy Kono','kono-gentle',250,115,16],
  ['Deep 27 Taster','deep-27',130,76,8],
  ['Orea V4 Bypass','v4-bypass',260,115,18],
  ['Orea O2 for Two','o2-fine',400,133,24],
  ['Z1 Micro','z1-micro',170,125,10],
  ['Big Boy Litre','big-boy-litre',1000,242,60],
  ['Stagg XF Batch','stagg-xf',680,197,45],
  ['Chemex Kone','chemex-kone',750,195,50],
  ['Bloom over Ice','bloom-ice',300,105,28.5,175],
  ['Stagg X Nest','stagg-nest',425,183,25],
  ['Pulsar Low Bed','pulsar-low',340,217,20],
  ['Tricolate 1:20','tricolate-400',400,270,20],
  ['Ceado Hoop','ceado-hoop',300,50,18],
  ['Karlsbad Pot','karlsbad',350,140,22],
  ['Nel Light','nel-light',208,120,13],
  ['Phin Classic','phin-118',118,69,14],
  ['Travel Drip Bag','drip-bag',180,126,12]
].map(([name,file,grams,seconds,dose,ice,iceTime='before tare']) => ({name,file,grams,seconds,dose,ice,iceTime}));

const levers = [
  ['robot-16',16,2,32,30], ['robot-light',18,2.5,45,30], ['robot-ground',14,2,28,30],
  ['flair-58',18,2,36,32.5], ['flair-pro2',20,3,60,40], ['flair-pro3',16,1.5,24,null]
];

const pourCount = 3 + filters.length;
const defaultCount = pourCount + levers.length;
module.exports = { filters, levers, pourCount, defaultCount };
