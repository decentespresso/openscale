const brewerGuides = [
  { "group": "Hario V60", "categories": ["cone"],
    "pour_count": 2,
    "source": "https://www.hario-europe.com/blogs/hario-community/v60-ambassadors-pete-licata",
    "adaptation": "Pete Licata via Hario Europe. The bloom, final 50 g and fast-slow-fast sequence are his. The 130 g changeover and pour speeds are suggested. Here 1 ml is treated as 1 g.",
    "photo": {"file":"licata-v60.webp","subject":"Water striking the centre of a coffee bed in a clay-orange ceramic V60","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Licata V60", "dose_dg": 180, "timing": "time",
        "cover": {"icon":"cone","color":"amber"},
        "steps": [
          {"target_dg":500,"seconds":10,"cue":"Wet the bed"},
          {"target_dg":0,"seconds":20,"cue":"Let bloom"},
          {"target_dg":1300,"seconds":10,"cue":"Fast circles"},
          {"target_dg":2500,"seconds":60,"cue":"Slow centre"},
          {"target_dg":3000,"seconds":7,"cue":"Speed up"}
        ],
        "notes": "Try this with a light natural. Bloom for 30 seconds from first water. Make the rest one continuous pour: start briskly, slow to a thin stream in the centre, then stir up the bed with the last 50 g. Aim to finish draining near 2:30.",
        "prep": {"brewer":"Hario V60, ceramic","grind":"Medium-fine","temperature_c":94}
      }
    }
  },
  { "group": "Hario V60", "categories": ["cone"],
    "source": "https://www.bestcoffee.guide/blogs/brewing-coffee/what-is-the-osmotic-flow-method-of-coffee-brewing",
    "adaptation": "Best Coffee, Osmotic Flow. The guide specifies the dose, water, grind, 30 s bloom and one-third transition. Temperature, pulse sizes and pace are starting points.",
    "photo": {"file":"osmotic-dome.webp","subject":"Foamy coffee dome with a dry outer ring in a cone paper filter","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "V60 Osmotic", "dose_dg": 200, "timing": "time",
        "cover": {"icon":"cone","color":"amber"},
        "steps": [
          {"target_dg":300,"seconds":10,"cue":"Keep rim dry"},
          {"target_dg":0,"seconds":20,"cue":"Watch dome rise"},
          {"target_dg":480,"seconds":9,"cue":"Centre pulse"},
          {"target_dg":0,"seconds":12,"cue":"Let dome settle"},
          {"target_dg":660,"seconds":9,"cue":"Centre pulse"},
          {"target_dg":0,"seconds":12,"cue":"Let dome settle"},
          {"target_dg":830,"seconds":9,"cue":"Centre pulse"},
          {"target_dg":0,"seconds":10,"cue":"Let dome settle"},
          {"target_dg":2500,"seconds":84,"cue":"Trace bubbles"}
        ],
        "notes": "Use fresh coffee that rises into a dome. Leave a dry ring at the edge. Pulse in the centre, stopping before the dome splits. Once a third of the water is in, trace small circles around the pale bubbles. Follow the dome rather than the clock. Allow 3-4 minutes.",
        "prep": {"brewer":"Hario V60, narrow-spout kettle","grind":"Medium-fine","temperature_c":90}
      }
    }
  },
  { "group": "Hario V60", "categories": ["cone"],
    "source": "https://coffeechronicler.com/hario-v60-recipe-guide/",
    "adaptation": "The Coffee Chronicler, Show Horse. First two pour lengths and the 1:30 restart are estimates. Let the bed empty before the final 120 g at 1.5 g/s, within the published 1-2 ml/s.",
    "photo": {"file":"show-horse.webp","subject":"Low gooseneck spout making a fine stream over a white V60","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "V60 Show Horse", "dose_dg": 150, "timing": "time",
        "cover": {"icon":"cone","color":"mint"},
        "steps": [
          {"target_dg":600,"seconds":10,"cue":"Broad bloom"},
          {"target_dg":0,"seconds":35,"cue":"Let bloom"},
          {"target_dg":1200,"seconds":8,"cue":"Pour from high"},
          {"target_dg":0,"seconds":37,"cue":"Drain fully"},
          {"target_dg":2400,"seconds":80,"cue":"Low and slow"}
        ],
        "notes": "For a light washed coffee, wet the bed generously. Pour the next 60 g firmly from a little higher up, circling out and back. Wait for the bed to drain. Keep the last stream close to the bed, drawing tiny circles with no more than 1-1.5 cm of water over the grounds.",
        "prep": {"brewer":"Hario V60, cone paper","grind":"Medium (C40: 23-28 clicks)","temperature_c":93}
      }
    }
  },
  { "group": "Hario V60", "categories": ["cone"],
    "source": "https://kurasu.kyoto/blogs/kurasu-journal/make-your-valentine-s-day-perfect-with-our-house-blend-dark-bright-aromatic-orange-peel-and-rich-bitter-sweet-dark-chocolate",
    "adaptation": "Kosuke at Kurasu Kyoto, House Blend Dark. The V60, 16 g dose, fine grind, 91 C water and single 200 g pour in 30 s are from the guide.",
    "photo": {"file":"v60-dark.webp","subject":"Single stream stirring a dark roast in a black ceramic V60","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "V60 Dark Roast", "dose_dg": 160, "timing": "time",
        "cover": {"icon":"cone","color":"amber"},
        "steps": [
          {"target_dg":2000,"seconds":30,"cue":"One steady pour"}
        ],
        "notes": "For a small, strong cup with a dark roast, use a fine grind and keep contact short. Wet the bed evenly and finish the full 200 g in one go. Skip the bloom pause. Aim to finish draining at 1:10-1:20 from the first water, not 30 seconds.",
        "prep": {"brewer":"Hario V60, cone paper","grind":"Fine, as for iced pour-over","temperature_c":91}
      }
    }
  },
  { "group": "Hario V60", "categories": ["cone","diffuser"],
    "source": "https://coffeechronicler.com/review-hario-drip-assist/",
    "adaptation": "The Coffee Chronicler, standard Drip-Assist method. Used the published split and 40 s wait. Temperature and pour durations are suggested to keep the outer reservoir from overflowing.",
    "photo": {"file":"drip-assist.webp","subject":"Clear two-zone Drip-Assist on a red V60 with water in its outer ring","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "V60 Drip-Assist", "dose_dg": 190, "timing": "time",
        "cover": {"icon":"cone","color":"mint"},
        "steps": [
          {"target_dg":600,"seconds":10,"cue":"Inner ring"},
          {"target_dg":0,"seconds":40,"cue":"Let bloom"},
          {"target_dg":1500,"seconds":30,"cue":"Inner ring"},
          {"target_dg":3000,"seconds":40,"cue":"Outer ring"}
        ],
        "notes": "Fit the Drip-Assist before tare. Use the small inner reservoir for the bloom and the next 90 g. At 150 g, move the stream to the outer ring. Keep it below the overflow lip so the last half showers the bed gently. A regular kettle works well here.",
        "prep": {"brewer":"Hario V60 02 with Drip-Assist","grind":"A little finer than your usual V60","temperature_c":92}
      }
    }
  },
  { "group": "Melodrip", "categories": ["cone","flat","diffuser"],
    "source": "https://melodrip.co/pages/recipes",
    "adaptation": "Melodrip, basic recipe for all drippers. Used the 93 C starter recipe, with a 5 g/s shower in the cleaner profile range. Later starts estimate the 1 cm water-level cue.",
    "photo": {"file":"melodrip.webp","subject":"Handheld Melodrip dish showering coffee in a white paper-lined cone","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Melodrip Clean", "dose_dg": 150, "timing": "time",
        "cover": {"icon":"cone","color":"mint"},
        "steps": [
          {"target_dg":450,"seconds":11,"cue":"Direct bloom"},
          {"target_dg":0,"seconds":4,"cue":"Gentle stick stir"},
          {"target_dg":0,"seconds":30,"cue":"Let bloom"},
          {"target_dg":1050,"seconds":12,"cue":"Via Melodrip"},
          {"target_dg":0,"seconds":23,"cue":"Watch level"},
          {"target_dg":1650,"seconds":12,"cue":"Via Melodrip"},
          {"target_dg":0,"seconds":23,"cue":"Watch level"},
          {"target_dg":2400,"seconds":15,"cue":"Via Melodrip"}
        ],
        "notes": "Bloom directly from the kettle. Gently stir with a thin stick to wet the lower grounds. For all three remaining pours, hold the dish above the bed and pour through it. Start the next pulse when about 1 cm of water remains over the coffee. Aim for 2:30-3:30 overall.",
        "prep": {"brewer":"Melodrip, cone or flat-bottom paper dripper","grind":"One setting finer than usual","temperature_c":93}
      }
    }
  },
  { "group": "Hario Mugen", "categories": ["cone"],
    "source": "https://www.hario-usa.com/blogs/recipes-and-more-from-friends/v60-mugen-recipe-with-lamill-coffee",
    "adaptation": "Wyatt Smeaton of LAMILL Coffee via Hario USA, 8 oz Mugen. Published dose, water, grind and 40 s pour. The guide calls for hot water; 94 C is a suggested start.",
    "photo": {"file":"mugen-one.webp","subject":"White Mugen with a raised star pattern on a pale slotted holder","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Mugen One Pour", "dose_dg": 165, "timing": "time",
        "cover": {"icon":"cone","color":"iris"},
        "steps": [
          {"target_dg":2250,"seconds":40,"cue":"Spiral out"}
        ],
        "notes": "Rinse the paper so it sits flush against the walls. Make a shallow hollow in the middle of the grounds. Pour into it and widen the circles steadily for 40 seconds without a bloom pause. Leave the cone alone to drain, about 3:00-3:30 from first water.",
        "prep": {"brewer":"Hario Mugen, cone paper","grind":"Medium","temperature_c":94}
      }
    }
  },
  { "group": "Hario W60", "categories": ["cone"],
    "source": "https://www.hario-europe.com/blogs/hario-community/ngoc-hoangs-w60-dripper-recipe",
    "adaptation": "Ngoc Hoang via Hario Europe. Pour starts, weights, middle pour length and removal time follow her W60 guide. The first and last 10 s pours are suggested.",
    "photo": {"file":"w60-mesh.webp","subject":"Flat circular coffee bed in the dark mesh insert of a white ceramic W60","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "W60 Dual Filter", "dose_dg": 120, "timing": "time",
        "cover": {"icon":"flat","color":"iris"},
        "steps": [
          {"target_dg":500,"seconds":10,"cue":"Wet mesh bed"},
          {"target_dg":0,"seconds":20,"cue":"Let bloom"},
          {"target_dg":1500,"seconds":30,"cue":"Even circles"},
          {"target_dg":0,"seconds":60,"cue":"Let it drain"},
          {"target_dg":2000,"seconds":10,"cue":"Final 50 g"}
        ],
        "notes": "Seat the rinsed cone paper below the flat mesh and put the coffee in the mesh, not the paper. Keep the middle pour steady for 30 seconds. Leave a full minute before the last 50 g. Remove the dripper at 3:15.",
        "prep": {"brewer":"Hario W60, flat mesh above a cone paper","grind":"Medium-coarse","temperature_c":98}
      }
    }
  },
  { "group": "Hario Switch", "categories": ["cone","valve"],
    "source": "https://www.hario-europe.com/blogs/hario-community/ole-kristian-boens-switch-recipe",
    "adaptation": "Ole Kristian Bøen via Hario Europe. The dose, water, valve changes, grind and heat follow his guide. Added 5 g/s pours and a 5 s release cue.",
    "photo": {"file":"switch-boen.webp","subject":"Glass Switch steeping coffee on a black valve base with a clear paddle","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Boen Switch", "dose_dg": 165, "timing": "time",
        "cover": {"icon":"cone","color":"rose"},
        "steps": [
          {"target_dg":500,"seconds":10,"cue":"Closed: bloom"},
          {"target_dg":0,"seconds":30,"cue":"Keep closed"},
          {"target_dg":1500,"seconds":20,"cue":"Open: centre"},
          {"target_dg":0,"seconds":30,"cue":"Leave open"},
          {"target_dg":2400,"seconds":18,"cue":"Close: circle"},
          {"target_dg":0,"seconds":22,"cue":"Steep closed"},
          {"target_dg":0,"seconds":5,"cue":"Open valve now"}
        ],
        "notes": "Start with the valve CLOSED. At 0:40 open it and pour straight down the centre. Close at 1:30, pour the last 90 g in circles and steep. Open at 2:10 and leave it open to drain. Expect the last drips near 3:00-3:15.",
        "prep": {"brewer":"Hario Switch 02, glass","grind":"Medium-fine","temperature_c":96}
      }
    }
  },
  { "group": "Hario Switch", "categories": ["cone","valve"],
    "ice_after_g": 150,
    "source": "https://kurasu.kyoto/blogs/recipe/new-hario-v60-switch-iced-coffee-recipe",
    "adaptation": "Kurasu Kyoto, iced Switch. The hot water, release time and ice follow the guide. Suggested 8 s first pour and 5 s release cue. Ice goes in after drawdown, not at tare.",
    "photo": {"file":"switch-ice.webp","subject":"Switch draining into a glass pot with a separate glass of ice beside it","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Switch on Ice", "dose_dg": 150, "timing": "time",
        "cover": {"icon":"cone","color":"blue"},
        "steps": [
          {"target_dg":400,"seconds":8,"cue":"Closed: bloom"},
          {"target_dg":0,"seconds":32,"cue":"Keep closed"},
          {"target_dg":1400,"seconds":20,"cue":"Small circles"},
          {"target_dg":0,"seconds":5,"cue":"Open valve now"}
        ],
        "notes": "Keep the server empty and the valve CLOSED at the start. Draw small circles around the centre for both pours. Release at 1:00. Once it drains, about 1:45-2:00, stop recording and remove the dripper. Add 150 g ice AFTER brewing and stir to chill.",
        "prep": {"brewer":"Hario Switch, cone paper","grind":"Medium (Fellow Ode: 6.1)","temperature_c":95}
      }
    }
  },
  { "group": "Pour-over dripper", "categories": ["cone"],
    "ice_g": 70,
    "source": "https://kurasu.kyoto/blogs/kurasu-journal/flash-brew-iced-coffee-kenya-kangocho-aa-brazil-joao-hamilton",
    "adaptation": "Kurasu Kyoto, Kenya and Brazil flash brew. Selected 70 g from 65-70 g ice. The starts and totals are published; cone, temperature and pour speeds are suggestions.",
    "photo": {"file":"kyoto-flash.webp","subject":"Clear cone dripper above a small glass of dark coffee swirling around ice cubes","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Kyoto Flash", "dose_dg": 150, "timing": "time",
        "cover": {"icon":"cone","color":"blue"},
        "steps": [
          {"target_dg":400,"seconds":8,"cue":"Wet the bed"},
          {"target_dg":0,"seconds":32,"cue":"Let bloom"},
          {"target_dg":1000,"seconds":12,"cue":"Even circles"},
          {"target_dg":0,"seconds":18,"cue":"Let it drain"},
          {"target_dg":1500,"seconds":17,"cue":"Gentle finish"}
        ],
        "notes": "For one small glass of light-roast coffee, rinse and empty the server. Add 70 g ice BEFORE tare. Pour the last 50 g slowly and close to the bed to keep the grounds still. Aim to finish draining at 1:40-1:45. Stir until the ice melts.",
        "prep": {"brewer":"Pour-over dripper, cone paper","grind":"Finer than a regular hot pour-over","temperature_c":93}
      }
    }
  },
  { "group": "Kalita Wave", "categories": ["flat"],
    "source": "https://kurasu.kyoto/blogs/kurasu-journal/kalita-wave-brewing-guide-how-we-do-it-at-kurasu",
    "adaptation": "Kurasu Kyoto, Kalita Wave. Used 92 C within 90-93 C and a 0:35 restart within 30-40 s. Suggested the single-cup 155 and timings for the first and last pours.",
    "photo": {"file":"wave-solo.webp","subject":"Small steel Wave with a dark grip and pleated paper on a blue porcelain cup","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Kurasu Wave", "dose_dg": 150, "timing": "time",
        "cover": {"icon":"flat","color":"amber"},
        "steps": [
          {"target_dg":300,"seconds":10,"cue":"Wet evenly"},
          {"target_dg":0,"seconds":25,"cue":"Let bloom"},
          {"target_dg":1500,"seconds":30,"cue":"Slow circles"},
          {"target_dg":0,"seconds":40,"cue":"Let bed fall"},
          {"target_dg":2500,"seconds":20,"cue":"Final 100 g"}
        ],
        "notes": "Rinse the wave paper, empty the cup and level the grounds. Wet the whole bed with just 30 g. Take 30 seconds to add the next 120 g, then give the water level time to fall. Start the final 100 g at 1:45. Look for a 2:30-2:45 finish.",
        "prep": {"brewer":"Kalita Wave 155 with wave paper","grind":"Medium-coarse","temperature_c":92}
      }
    }
  },
  { "group": "Origami", "categories": ["flat"],
    "source": "https://roguewavecoffee.ca/blogs/coffee-education/how-to-make-an-origami-pour-over-with-kalita-wave-filter",
    "adaptation": "Ply at Rogue Wave Coffee, Origami with a reshaped Wave 185 filter. Uses the published dose, temperature, starts and targets. Pour speeds are suggestions.",
    "photo": {"file":"origami-wave.webp","subject":"Pleated flat-bottom paper nested in a green fluted Origami dripper","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Origami Wave", "dose_dg": 150, "timing": "time",
        "cover": {"icon":"flat","color":"mint"},
        "steps": [
          {"target_dg":600,"seconds":12,"cue":"Circle bloom"},
          {"target_dg":0,"seconds":33,"cue":"Let bloom"},
          {"target_dg":1400,"seconds":14,"cue":"Pour higher"},
          {"target_dg":0,"seconds":16,"cue":"Let bed fall"},
          {"target_dg":2000,"seconds":12,"cue":"Even pour"},
          {"target_dg":0,"seconds":13,"cue":"Pause"},
          {"target_dg":2550,"seconds":11,"cue":"Pour then swirl"}
        ],
        "notes": "Dampen the pleats and gently press the paper deeper into the ribs to narrow its flat base. Finish rinsing and empty the server. Lift the kettle a little for pour two to agitate the grounds. Give the last pour a light swirl. Aim for 2:20 overall.",
        "prep": {"brewer":"Origami S or M, Kalita Wave 185 paper","grind":"Medium-fine","temperature_c":92}
      }
    }
  },
  { "group": "Kalita Hasami", "categories": ["wedge"],
    "source": "https://kurasu.kyoto/blogs/kurasu-journal/brewing-with-kalita-hasami-101-102-dripper",
    "adaptation": "Kurasu Kyoto, Kalita Hasami 101/102. Uses its published 90/180/240 g targets and pour durations, with the five seconds of agitation shown as a separate step.",
    "photo": {"file":"hasami-101.webp","subject":"Smooth white Hasami wedge dripper with trapezoid paper over a stoneware cup","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Hasami 101", "dose_dg": 150, "timing": "time",
        "cover": {"icon":"flat","color":"mint"},
        "steps": [
          {"target_dg":900,"seconds":15,"cue":"Wide circles"},
          {"target_dg":0,"seconds":5,"cue":"Stir gently"},
          {"target_dg":0,"seconds":25,"cue":"Let bed settle"},
          {"target_dg":1800,"seconds":15,"cue":"Circle out"},
          {"target_dg":0,"seconds":15,"cue":"Wait"},
          {"target_dg":2400,"seconds":10,"cue":"Final circles"}
        ],
        "notes": "Fit and rinse the trapezoid filter. Use a light roast. The large first pour wets the bed quickly. Stir the slurry for five seconds, then let it settle until 0:45. Cover the entire bed with the two shorter pours. Allow about 3:00 in all.",
        "prep": {"brewer":"Kalita Hasami 101 or 102, matching trapezoid paper","grind":"Filter grind","temperature_c":90}
      }
    }
  },
  { "group": "Timemore B75", "categories": ["flat"],
    "source": "https://coffeechronicler.com/timemore-b75-review/",
    "adaptation": "The Coffee Chronicler, Timemore B75. Used the published second and third pour windows. First pour set to 9 s, with 0:45 measured from the start. Try 94 C for a light roast.",
    "photo": {"file":"b75-quick.webp","subject":"Clear B75 with vertical facets and white wave paper on a glass server","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "B75 Quick Flow", "dose_dg": 150, "timing": "time",
        "cover": {"icon":"flat","color":"iris"},
        "steps": [
          {"target_dg":450,"seconds":9,"cue":"Even bloom"},
          {"target_dg":0,"seconds":36,"cue":"Let bloom"},
          {"target_dg":1250,"seconds":15,"cue":"Circle pour"},
          {"target_dg":0,"seconds":15,"cue":"Let bed fall"},
          {"target_dg":2500,"seconds":30,"cue":"Small circles"}
        ],
        "notes": "Try this fast flat bed with a coffee that tends to clog paper. Rinse the fluted filter. Cover the grounds in circles after the bloom. At 1:15, slow down and shrink the circles for the final half. Look for the last drops between 2:10 and 2:30.",
        "prep": {"brewer":"Timemore B75, wave paper","grind":"C40: about 22 clicks or K-Ultra: 6-6.5","temperature_c":94}
      }
    }
  },
  { "group": "FLO", "categories": ["flat"],
    "source": "https://kurasu.kyoto/blogs/kurasu-journal/our-basic-recipe-for-light-roast-coffee-brewed-with-flo-dripper",
    "adaptation": "Kurasu Kyoto, FLO light roast. The pour windows, disc and filter follow the shop recipe. The grind is a suggested starting point; adjust it to the drawdown.",
    "photo": {"file":"flo-light.webp","subject":"Silver FLO dripper on a thin metal plate with pleated paper and wet grounds","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "FLO Light", "dose_dg": 120, "timing": "time",
        "cover": {"icon":"flat","color":"rose"},
        "steps": [
          {"target_dg":400,"seconds":7,"cue":"Vary height"},
          {"target_dg":0,"seconds":33,"cue":"Let bloom"},
          {"target_dg":1200,"seconds":12,"cue":"Low circles"},
          {"target_dg":0,"seconds":28,"cue":"Let bed fall"},
          {"target_dg":2000,"seconds":12,"cue":"Low circles"}
        ],
        "notes": "Fit the Medium disc and a wave filter. For a light roast, move the kettle tip up and down during the first pour to wet every patch. Switch to a low spout and just a few gentle circles for each 80 g addition. Aim to drain near 2:20.",
        "prep": {"brewer":"FLO dripper, Medium disc and Origami Wave filter","grind":"Medium-fine (starting point)","temperature_c":90}
      }
    }
  },
  { "group": "April Brewer", "categories": ["flat"],
    "source": "https://www.aprilcoffeeroasters.com/coffee-inf-recipes/volcan-azul",
    "adaptation": "April Coffee Roasters, Volcan Azul, SP Costa Rica filter recipe. The two 60/40 splits, starts, grind and temperature are published. Each pour is paced to 15 s here.",
    "photo": {"file":"april-60-40.webp","subject":"Pastel pink flat-bottom April Brewer on a glass server, water pouring into the centre","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "April 60-40", "dose_dg": 130, "timing": "time",
        "cover": {"icon":"flat","color":"mint"},
        "steps": [
          {"target_dg":1000,"seconds":15,"cue":"60 circle, 40 centre"},
          {"target_dg":0,"seconds":15,"cue":"Pause"},
          {"target_dg":2000,"seconds":15,"cue":"60 circle, 40 centre"}
        ],
        "notes": "Two pours, no separate bloom. Start each 100 g pour in circles and switch to a centre stream for the last 40 g without stopping. Change to centre when the scale reads 60 g on the first pour and 160 g on the second. Let it drain for a total of 2-3 minutes.",
        "prep": {"brewer":"April Brewer, flat-bottom paper","grind":"700 microns","temperature_c":94}
      }
    }
  },
  { "group": "Torch Donut", "categories": ["wedge"],
    "source": "https://kurasu.kyoto/blogs/kurasu-journal/torch-donut-dripper-brewing-guide-how-we-do-it-at-kurasu",
    "adaptation": "Kurasu Kyoto, Torch Donut. Selected 18 g from 18-19 g, and 12 s within the 10-13 s finishing pours. The remaining targets and starts follow the published schedule.",
    "photo": {"file":"torch-donut.webp","subject":"Black porcelain Torch Donut with folded paper in a thin blond wooden ring","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Torch Donut", "dose_dg": 180, "timing": "time",
        "cover": {"icon":"cone","color":"amber"},
        "steps": [
          {"target_dg":360,"seconds":10,"cue":"Gentle bloom"},
          {"target_dg":0,"seconds":30,"cue":"Let bloom"},
          {"target_dg":1000,"seconds":20,"cue":"Hold one spot"},
          {"target_dg":0,"seconds":10,"cue":"Pause"},
          {"target_dg":1500,"seconds":12,"cue":"Out and back"},
          {"target_dg":0,"seconds":8,"cue":"Pause"},
          {"target_dg":2000,"seconds":12,"cue":"Out and back"}
        ],
        "notes": "Use medium-dark coffee. Let the first 36 g soak in slowly. Keep the spout still for the next 64 g. For both finishing pours, move from the middle outwards and then back in. The deep bed should finish around 2:20-2:30 for a short, rich cup.",
        "prep": {"brewer":"Torch Donut, folded wedge paper","grind":"Coarse","temperature_c":88}
      }
    }
  },
  { "group": "Torch Mountain", "categories": ["flat"],
    "source": "https://kurasu.kyoto/blogs/kurasu-journal/torch-mountain-dripper-brewing-guide",
    "adaptation": "Kurasu Kyoto, Torch Mountain. Chose the Wave 155 paper and 92 C from the listed options. The first and last pour lengths are suggestions.",
    "photo": {"file":"torch-mountain.webp","subject":"Low white Torch Mountain dripper with fluted paper in a blond wooden ring","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Torch Mountain", "dose_dg": 140, "timing": "time",
        "cover": {"icon":"flat","color":"iris"},
        "steps": [
          {"target_dg":300,"seconds":12,"cue":"Slow bloom"},
          {"target_dg":0,"seconds":18,"cue":"Rest or stir"},
          {"target_dg":1000,"seconds":30,"cue":"Slow circles"},
          {"target_dg":2100,"seconds":20,"cue":"Widen circles"}
        ],
        "notes": "Seat the dripper in its wooden base. Rinse the fluted paper. Wet the coffee very slowly and, for a light roast, give it one gentle stir. Feed in 70 g over half a minute, then increase the stream at 1:00. Let the bed drain until about 2:00.",
        "prep": {"brewer":"Torch Mountain, Kalita Wave 155 paper","grind":"Medium-coarse","temperature_c":92}
      }
    }
  },
  { "group": "Kono", "categories": ["cone"],
    "source": "https://roguewavecoffee.ca/blogs/coffee-education/recipe-lazy-kono-pour-over",
    "adaptation": "Dave L. at Rogue Wave Coffee. Picked 0:40 for pour two. Pour speeds and the 1:30 restart are guides; the source uses bed exposure for the last pour.",
    "photo": {"file":"kono-gentle.webp","subject":"Glossy red Kono with a slender curved handle on a clear coffee pot","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Lazy Kono", "dose_dg": 160, "timing": "time",
        "cover": {"icon":"cone","color":"rose"},
        "steps": [
          {"target_dg":500,"seconds":12,"cue":"Gentle circles"},
          {"target_dg":0,"seconds":28,"cue":"Let bloom"},
          {"target_dg":1500,"seconds":25,"cue":"Spiral out"},
          {"target_dg":0,"seconds":25,"cue":"Watch the bed"},
          {"target_dg":2500,"seconds":25,"cue":"Pour and swirl"}
        ],
        "notes": "Level the bed. For each pour, work out from the centre with a low stream that barely disturbs the grounds. Let the bed just reappear before the last 100 g, even if the timing differs. Finish with one gentle swirl. Aim for 2:40 or less.",
        "prep": {"brewer":"Kono, cone paper","grind":"Slightly coarser than your normal pour-over","temperature_c":93}
      }
    }
  },
  { "group": "CAFEC DEEP 27", "categories": ["cone"],
    "sources": ["https://kurasu.kyoto/blogs/kurasu-journal/youtube-cafecs-new-flower-dripper-deep-27","https://www.youtube.com/watch?v=-68OSSDsiuk&t=809s"],
    "adaptation": "Yozo at Kurasu Kyoto, DEEP 27 video at 13:29. The dose, four pours, 30 s bloom and 20 s cadence are his. Grind, temperature and 5 g/s pace are starting points.",
    "photo": {"file":"deep-27.webp","subject":"Tall clear fluted DEEP 27 cone over a small white cup","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Deep 27 Taster", "dose_dg": 80, "timing": "time",
        "cover": {"icon":"cone","color":"mint"},
        "steps": [
          {"target_dg":400,"seconds":8,"cue":"Wet small bed"},
          {"target_dg":0,"seconds":22,"cue":"Let bloom"},
          {"target_dg":700,"seconds":6,"cue":"Add 30 g"},
          {"target_dg":0,"seconds":14},
          {"target_dg":1000,"seconds":6,"cue":"Add 30 g"},
          {"target_dg":0,"seconds":14},
          {"target_dg":1300,"seconds":6,"cue":"Last 30 g"}
        ],
        "notes": "A tasting cup for a small sample of coffee. Rinse the narrow paper and discard the rinse. Settle the grounds deep in the tip. Start with 40 g, then give the bed three small pulses at 0:30, 0:50 and 1:10. Allow 1:30-2:00 in all.",
        "prep": {"brewer":"CAFEC DEEP 27, matching narrow paper","grind":"Medium-fine","temperature_c":93}
      }
    }
  },
  { "group": "Orea V4", "categories": ["flat"],
    "source": "https://www.orea.uk/guides-v4",
    "adaptation": "Matteo D’Ottavio via Orea V4, The Bypass. Uses the Open bottom, 5 g/s bloom and published 4 g/s main pours. The variable dilution is not poured through the bed.",
    "photo": {"file":"v4-bypass.webp","subject":"Black Orea V4 on a scalloped metal plate beside a small pitcher of water","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Orea V4 Bypass", "dose_dg": 180, "timing": "time",
        "cover": {"icon":"flat","color":"iris"},
        "steps": [
          {"target_dg":600,"seconds":12,"cue":"Circle to centre"},
          {"target_dg":0,"seconds":28,"cue":"Let bloom"},
          {"target_dg":1600,"seconds":25,"cue":"Circle to centre"},
          {"target_dg":0,"seconds":25,"cue":"Let bed fall"},
          {"target_dg":2600,"seconds":25,"cue":"Circle to centre"}
        ],
        "notes": "Switch from circles to a centre stream within each pour. Slow down on the last two. Once drained, around 2:30-3:00, stop recording and remove the dripper. Taste, then add 15-30 g of hot water directly to the cup, a little at a time. That water is outside the 260 g plan.",
        "prep": {"brewer":"Orea V4 Narrow, Open bottom with wave paper","grind":"Medium-coarse (C40: 20-24 clicks)","temperature_c":96}
      }
    }
  },
  { "group": "Orea O2", "categories": ["flat"],
    "source": "https://www.orea.uk/guides-o2",
    "adaptation": "Orea O2, Fine for Two. Follows the published 120 g first pour, 0:40 restart and 3 g/s finish. Used the standard 5 g/s to start, about 1 g per ml, and chose Wave 185 paper.",
    "photo": {"file":"o2-fine.webp","subject":"Fine stream falling into a glossy black Orea O2 beside two pale green cups","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Orea O2 for Two", "dose_dg": 240, "timing": "time",
        "cover": {"icon":"flat","color":"mint"},
        "steps": [
          {"target_dg":1200,"seconds":24,"cue":"Broad spiral"},
          {"target_dg":0,"seconds":16,"cue":"Let level fall"},
          {"target_dg":4000,"seconds":93,"cue":"Hold at 3 g/s"}
        ],
        "notes": "Use a light roast and start with the brewer at room temperature. Wet the whole bed in one spiral. At 0:40 begin a very slow, continuous spiral, replacing water as it drains. Keep the water level steady rather than filling the brewer. Look for a 3:30-4:30 finish.",
        "prep": {"brewer":"Orea O2, Wave 185 paper","grind":"Medium-fine (C40: 19-22 clicks)","temperature_c":90}
      }
    }
  },
  { "group": "Orea Big Boy", "categories": ["flat"],
    "source": "https://www.orea.uk/guides-big-boy",
    "adaptation": "Orea Big Boy, The Litre. The four targets and starts are published. Used about 6 g/s with a slightly faster bloom. One litre is the water input, not beverage yield.",
    "photo": {"file":"big-boy-litre.webp","subject":"A broad black Big Boy batch dripper with a large pleated filter and a roomy carafe","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Big Boy Litre", "dose_dg": 600, "timing": "time",
        "cover": {"icon":"flat","color":"amber"},
        "steps": [
          {"target_dg":1600,"seconds":25,"cue":"Wide spiral"},
          {"target_dg":0,"seconds":35,"cue":"Let bloom"},
          {"target_dg":4400,"seconds":47,"cue":"Full spiral"},
          {"target_dg":0,"seconds":28,"cue":"Watch the bed"},
          {"target_dg":7200,"seconds":47,"cue":"Full spiral"},
          {"target_dg":0,"seconds":13,"cue":"Watch the bed"},
          {"target_dg":10000,"seconds":47,"cue":"Last spiral"}
        ],
        "notes": "For four cups, use a stable server that holds at least a litre and check the total load against your scale limit. Wet the paper with cool water and discard the rinse. Cover the wide bed in spirals. Let the water nearly reach the grounds before each new pour.",
        "prep": {"brewer":"Orea Big Boy, Big Boy wave paper","grind":"Coarse (C40: 25-29 clicks)","temperature_c":92}
      }
    }
  },
  { "group": "Fellow Stagg XF", "categories": ["flat"],
    "source": "https://fellowproducts.com/blogs/brew-talks/fellow-drops-pts-coffee-dimtu-shakiso-stagg-xf-dripper-brew-recipe",
    "adaptation": "Hailie Stevens at Fellow, PT’s Dimtu Shakiso. Published dose, cumulative masses and 202 F. Chose a 30 s rest after wetting; later starts and speeds are suggestions.",
    "photo": {"file":"stagg-xf.webp","subject":"Tall matte black Stagg XF and matching pleated paper over a double-walled carafe","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Stagg XF Batch", "dose_dg": 450, "timing": "time",
        "cover": {"icon":"flat","color":"mint"},
        "steps": [
          {"target_dg":900,"seconds":15,"cue":"Wet all grounds"},
          {"target_dg":0,"seconds":30,"cue":"Let bloom"},
          {"target_dg":2900,"seconds":33,"cue":"Pour evenly"},
          {"target_dg":0,"seconds":27,"cue":"Check headroom"},
          {"target_dg":4900,"seconds":33,"cue":"Pour evenly"},
          {"target_dg":0,"seconds":27,"cue":"Check headroom"},
          {"target_dg":6800,"seconds":32,"cue":"Last 190 g"}
        ],
        "notes": "Use the tall XF dripper and a server with room for the whole batch. Rinse and seat the tall paper. Bloom, then add 200 g twice and finish with 190 g. Keep the stream over the grounds. Wait if the level is still high before the next addition.",
        "prep": {"brewer":"Fellow Stagg XF, tall XF paper","grind":"Fellow Ode: 3 and 2/3 (source setting)","temperature_c":94.4}
      }
    }
  },
  { "group": "Chemex", "categories": ["paperless"],
    "source": "https://ablebrewing.com/blogs/able-blog/beginner-s-guide-to-pour-over-with-kone-and-chemex-1",
    "adaptation": "Able Brewing, Kone and Chemex. Used 96 C, a 40 s bloom rest and 3:15 end of pouring within the guide ranges. Pour rates are averages, not a requirement to fill the cone.",
    "photo": {"file":"chemex-kone.webp","subject":"Steel Kone filter with a grey rim in the neck of a glass-handle Chemex","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Chemex Kone", "dose_dg": 500, "timing": "time",
        "cover": {"icon":"cone","color":"amber"},
        "steps": [
          {"target_dg":1000,"seconds":20,"cue":"Slow bloom"},
          {"target_dg":0,"seconds":40,"cue":"Watch bubbles"},
          {"target_dg":7500,"seconds":135,"cue":"Mostly centre"}
        ],
        "notes": "Use the reusable metal cone without paper. After the bloom, pour mostly into the middle, moving out to reach dry patches. Ease off whenever the bed rises too high. Finish pouring at 3:15 and let it drain to about 4:00. Let fines settle before decanting gently.",
        "prep": {"brewer":"Chemex 6-10 cup with Able Kone metal filter","grind":"Medium-fine","temperature_c":96}
      }
    }
  },
  { "group": "Espro Bloom", "categories": ["paperless"],
    "ice_g": 175,
    "source": "https://espro.com/blogs/coffee-talk/iced-bloom-pour-over-coffee-brewer",
    "adaptation": "Methodical Coffee via Espro, iced Bloom. Chose a 35 s rest within 30-45 s. The water weights and ice are published; 94 C and 5 g/s are suggestions.",
    "photo": {"file":"bloom-ice.webp","subject":"Steel Espro Bloom with a textured grey collar dripping over ice in a glass server","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Bloom over Ice", "dose_dg": 285, "timing": "time",
        "cover": {"icon":"flat","color":"blue"},
        "steps": [
          {"target_dg":500,"seconds":10,"cue":"Small circles"},
          {"target_dg":0,"seconds":35,"cue":"Let bloom"},
          {"target_dg":2250,"seconds":35,"cue":"Spiral out and in"},
          {"target_dg":0,"seconds":10,"cue":"Let level fall"},
          {"target_dg":3000,"seconds":15,"cue":"Last 75 g"}
        ],
        "notes": "Use a heat-safe server with room for at least 500 ml. Add 175 g ice BEFORE tare. Saturate the coffee gently, then spiral towards the sides and back. Let the level fall before the last 75 g. Allow another 15-30 seconds to drain and stir to chill.",
        "prep": {"brewer":"Espro Bloom, built-in steel filter","grind":"Coarse","temperature_c":94}
      }
    }
  },
  { "group": "Fellow Stagg X", "categories": ["flat"],
    "source": "https://fellowproducts.com/products/stagg-xf-pour-over-set",
    "adaptation": "Fellow, single cup with the Stagg X. Chose 95 C and five 52 g pulses within the suggested 40-60 g range. Pours advance by weight. Graph speeds are estimates.",
    "photo": {"file":"stagg-x-pulse.webp","subject":"Matte black Stagg X on a double-walled glass against yellow tiles","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Stagg X Pulse", "dose_dg": 200, "timing": "weight",
        "cover": {"icon":"flat","color":"gold"},
        "steps": [
          {"target_dg":400,"seconds":0,"pace_s":8,"cue":"Wet all grounds"},
          {"target_dg":0,"seconds":30,"cue":"Let bloom"},
          {"target_dg":920,"seconds":0,"pace_s":10,"cue":"Pulse 52 g"},
          {"target_dg":1440,"seconds":0,"pace_s":10,"cue":"Pulse 52 g"},
          {"target_dg":1960,"seconds":0,"pace_s":10,"cue":"Pulse 52 g"},
          {"target_dg":2480,"seconds":0,"pace_s":10,"cue":"Pulse 52 g"},
          {"target_dg":3000,"seconds":0,"pace_s":10,"cue":"Last 52 g"}
        ],
        "notes": "Rinse the paper in the short Stagg X, empty the glass and level the grounds. Wet with 40 g and rest 30 seconds. Add five 52 g pulses. Let the water level drop between pours as needed. Follow the weight, not the clock.",
        "prep": {"brewer":"Fellow Stagg X, pleated Stagg X paper","grind":"Medium-fine","temperature_c":95}
      }
    }
  },
  { "group": "Fellow Stagg X", "categories": ["flat"],
    "source": "https://coffeeadastra.com/2020/12/09/brewing-with-the-fellow-stagg-x-dripper/",
    "adaptation": "Jonathan Gagné, Coffee ad Astra. Used his 25 g, 1:17, 99 C and 5 g/s. Chose a 65 g bloom and four 90 g additions. The suggested starts approximate his water-level cue.",
    "photo": {"file":"stagg-nest.webp","subject":"Dark Stagg X with a small hollow in fresh grounds and white fluted filter paper","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Stagg X Nest", "dose_dg": 250, "timing": "time",
        "cover": {"icon":"flat","color":"rose"},
        "steps": [
          {"target_dg":650,"seconds":13,"cue":"Wet the hollow"},
          {"target_dg":0,"seconds":32,"cue":"Swirl to level"},
          {"target_dg":1550,"seconds":18,"cue":"Spiral"},
          {"target_dg":0,"seconds":22,"cue":"Tiny swirl"},
          {"target_dg":2450,"seconds":18,"cue":"Spiral"},
          {"target_dg":0,"seconds":22,"cue":"Tiny swirl"},
          {"target_dg":3350,"seconds":18,"cue":"Spiral"},
          {"target_dg":0,"seconds":22,"cue":"Tiny swirl"},
          {"target_dg":4250,"seconds":18,"cue":"Pour then swirl"}
        ],
        "notes": "Make a hollow in the grounds of a light roast. Start there, then swirl for 2-3 seconds to level the wet bed. After the bloom, sweep the full bed with each pour and give it a brief, gentle swirl. Pour again when the water sits about 2.5 cm above the coffee.",
        "prep": {"brewer":"Fellow Stagg X, pleated Stagg X paper","grind":"Your V60 setting (start medium-fine)","temperature_c":99}
      }
    }
  },
  { "group": "NextLevel Pulsar", "categories": ["disc","valve","diffuser"],
    "source": "https://coffeeadastra.com/2023/09/13/the-pulsar-dripper/",
    "adaptation": "Jonathan Gagné, Coffee ad Astra. Used 20 g, a triple-dose bloom, the 1:00 opening and 1:17 ratio. Seven 40 g pulses and their times approximate his level-based pours.",
    "photo": {"file":"pulsar-low.webp","subject":"Clear Pulsar with a black cap, shower screen and footed base with a clear valve","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Pulsar Low Bed", "dose_dg": 200, "timing": "time",
        "cover": {"icon":"flat","color":"iris"},
        "steps": [
          {"target_dg":600,"seconds":10,"cue":"Close at drips"},
          {"target_dg":0,"seconds":50,"cue":"Brief swirl, wait"},
          {"target_dg":1000,"seconds":7,"cue":"Open and pour"},
          {"target_dg":0,"seconds":18,"cue":"Watch level"},
          {"target_dg":1400,"seconds":7,"cue":"Short pulse"},
          {"target_dg":0,"seconds":18},
          {"target_dg":1800,"seconds":7,"cue":"Short pulse"},
          {"target_dg":0,"seconds":18},
          {"target_dg":2200,"seconds":7,"cue":"Short pulse"},
          {"target_dg":0,"seconds":18},
          {"target_dg":2600,"seconds":7,"cue":"Short pulse"},
          {"target_dg":0,"seconds":18},
          {"target_dg":3000,"seconds":7,"cue":"Short pulse"},
          {"target_dg":0,"seconds":18},
          {"target_dg":3400,"seconds":7,"cue":"Last pulse"}
        ],
        "notes": "Rinse and seat the disc. Add coffee, level and fit the cap before tare. Start OPEN and close as drops appear. Swirl gently by the base. Open at 1:00 and leave open. Pour through the cap in pulses, keeping about 1 cm of water over the bed. Follow the level over the timer. Aim for 3:30-4:30.",
        "prep": {"brewer":"NextLevel Pulsar, paper disc and dispersion cap","grind":"Medium-coarse (about 800 microns)","temperature_c":99}
      }
    }
  },
  { "group": "Tricolate", "categories": ["disc","diffuser"],
    "source": "https://pullandpourcoffee.com/scott-rao-tricolate-brew-recipe/",
    "adaptation": "Scott Rao via Pull & Pour. Used the published 20 g, 1:20 brew. Set the last pour at 4:00 within the 3-6 minute window. The pouring speeds are suggested; drawdown is not timed.",
    "photo": {"file":"tricolate-400.webp","subject":"Water falling from the Tricolate shower screen onto a flat bed of coffee","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Tricolate 1:20", "dose_dg": 200, "timing": "time",
        "cover": {"icon":"flat","color":"amber"},
        "steps": [
          {"target_dg":600,"seconds":10,"cue":"Wet via screen"},
          {"target_dg":0,"seconds":50,"cue":"Spin gently, wait"},
          {"target_dg":2300,"seconds":30,"cue":"Pour via screen"},
          {"target_dg":0,"seconds":150,"cue":"Spin, watch bed"},
          {"target_dg":4000,"seconds":30,"cue":"Pour then spin"}
        ],
        "notes": "Rinse the disc, level the bed and seat the screen before tare. Use water just off the boil. Spin gently after the first two pours. Wait for 1 cm of water over the bed before the last pour, usually 3:00-6:00. Spin more firmly to level it, then let it drain. Allow 7-10 minutes in total.",
        "prep": {"brewer":"Tricolate, paper disc and shower screen","grind":"Medium-fine, finer than ordinary pour-over","temperature_c":100}
      }
    }
  },
  { "group": "Ceado Hoop", "categories": ["disc"],
    "pour_count": 1,
    "sources": ["https://www.scottrao.com/blog/ceado-hoop","https://www.scottrao.com/blog/2024/12/13/advanced-hooping","https://www.kaffebox.no/product/ceado-hoop-coffee-brewer/"],
    "adaptation": "Scott Rao's two public Hoop articles describe the technique. Chose 18 g and 300 g within the KaffeBox guide's range. The 4 then 8 g/s speeds and 99 C are suggestions.",
    "photo": {"file":"ceado-hoop.webp","subject":"Water entering the outer ring of a black Hoop around a central chamber of coffee","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Ceado Hoop", "dose_dg": 180, "timing": "time",
        "cover": {"icon":"flat","color":"amber"},
        "steps": [
          {"target_dg":1000,"seconds":25,"cue":"Slow outer ring"},
          {"target_dg":3000,"seconds":25,"cue":"Faster in ring"}
        ],
        "notes": "Seat the paper rough side up. Rest the Hoop level on a wide server. Add grounds to the centre, then pour only into the outer ring. Move the spout side to side and speed up after 100 g without pausing. No bloom or swirl. Gently submerge any dry crust. Aim for 4:00 overall.",
        "prep": {"brewer":"Ceado Hoop, standard paper disc","grind":"Very coarse, coarser if it stalls","temperature_c":99}
      }
    }
  },
  { "group": "Karlsbader Kanne", "categories": ["paperless","diffuser"],
    "source": "https://www.coffeecircle.com/en/e/karlsbader-coffee-maker-how-to",
    "adaptation": "Coffee Circle, Karlsbader pot. Used 22 g, 350 ml, 96 C and the 30 s wait. Chose a 50 g bloom, both pour speeds and fitting the distributor before tare for a stable scale reading.",
    "photo": {"file":"karlsbad.webp","subject":"Water pouring onto the porcelain distributor of a fluted Karlsbader Kanne, lid set aside","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Karlsbad Pot", "dose_dg": 220, "timing": "time",
        "cover": {"icon":"flat","color":"iris"},
        "steps": [
          {"target_dg":500,"seconds":10,"cue":"Moisten grounds"},
          {"target_dg":0,"seconds":30,"cue":"Let bloom"},
          {"target_dg":3500,"seconds":100,"cue":"Feed slowly"}
        ],
        "notes": "Use the porcelain sieve without paper. Check the loaded pot is within the scale limit. Fit the distributor before tare so its weight never counts as water. Wet the grounds through it, wait 30 seconds, then feed it slowly without overflowing. Allow 4-5 minutes to drain from first water.",
        "prep": {"brewer":"Karlsbader Kanne, porcelain sieve and distributor","grind":"Very coarse and even","temperature_c":96}
      }
    }
  },
  { "group": "Cloth nel filter", "categories": ["paperless"],
    "source": "https://kurasu.kyoto/blogs/kurasu-journal/nel-drip-recipe-for-light-roast-coffee",
    "adaptation": "Kurasu Kyoto, light roast nel. Kurasu stops at 2:00 and uses any water left from 208 g for dilution. This guided version uses a 26 g bloom and aims to pour all 208 g through the cloth by 2:00. Both flow rates are suggested.",
    "photo": {"file":"nel-light.webp","subject":"Cotton flannel filter held in a metal hoop with a wooden handle on a glass pot","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Nel Light", "dose_dg": 130, "timing": "time",
        "cover": {"icon":"cone","color":"mint"},
        "steps": [
          {"target_dg":260,"seconds":13,"cue":"Slow circles"},
          {"target_dg":0,"seconds":27,"cue":"Wait for drops"},
          {"target_dg":2080,"seconds":80,"cue":"Circle to centre"}
        ],
        "notes": "Rinse the cloth hot, let it cool, squeeze and blot it dry. Rest the hoop on the server so its weight stays on the scale. Wet evenly, then at 0:40 circle until the drips turn steady. Move to the centre and keep the bed level. Aim for 208 g through the cloth by 2:00. After drawdown, stop recording before adding any extra water to taste.",
        "prep": {"brewer":"Cloth nel filter, hoop supported on a server","grind":"A little finer than your usual filter grind","temperature_c":92}
      }
    }
  },
  { "group": "Vietnamese phin", "categories": ["paperless"],
    "source": "https://nguyencoffeesupply.com/blogs/vietnamese-coffee-brew-guide/traditional-vietnamese-drip-phin",
    "adaptation": "Nguyen Coffee Supply, traditional drip phin. Converted the stated 1 and 4 US fl oz to about 30 and 118 g total. Used 92 C within 195-200 F and a 45 s rest. Pour speeds are suggested.",
    "photo": {"file":"phin-118.webp","subject":"Small steel phin with a flat tabbed lid dripping dark coffee into a clear glass","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Phin Classic", "dose_dg": 140, "timing": "time",
        "cover": {"icon":"flat","color":"amber"},
        "steps": [
          {"target_dg":300,"seconds":6,"cue":"Wet the press"},
          {"target_dg":0,"seconds":45,"cue":"Let it bloom"},
          {"target_dg":1180,"seconds":18,"cue":"Fill gently"}
        ],
        "notes": "Rest the plate and chamber on a heat-safe glass. Level the coffee and seat the press gently. Tare with the lid on the scale beside the glass. Bloom through the press, then fill slowly without overflowing. Move the lid onto the chamber. Look for drips by 2:00 and a finish near 5:00. Serve black or with condensed milk.",
        "prep": {"brewer":"Vietnamese phin, 4 oz with gravity press","grind":"Fine, for phin","temperature_c":92}
      }
    }
  },
  { "group": "Drip bag", "categories": ["bag"],
    "sources": ["https://kurasu.kyoto/blogs/kurasu-journal/how-to-make-a-great-cup-of-coffee-with-kurasu-coffee-drip-bag","https://kurasu.kyoto/blogs/kurasu-journal/how-to-brew-with-kurasu-drip-bag"],
    "adaptation": "Kurasu Kyoto, hot drip bag. The five starts and cumulative targets are published. Used the 12 g packet specified in their companion guide and suggested a 5 g/s stream.",
    "photo": {"file":"drip-bag.webp","subject":"Single-use paper coffee bag hung by white card tabs inside a cobalt travel mug","credit":"AI-generated illustration"},
    "document": {
      "format": "openscale.drs-recipe/v2",
      "recipe": {
        "name": "Travel Drip Bag", "dose_dg": 120, "timing": "time",
        "cover": {"icon":"flat","color":"mint"},
        "steps": [
          {"target_dg":250,"seconds":5,"cue":"Wet evenly"},
          {"target_dg":0,"seconds":25,"cue":"Let bloom"},
          {"target_dg":800,"seconds":11,"cue":"Fill slowly"},
          {"target_dg":0,"seconds":19,"cue":"Let it drain"},
          {"target_dg":1200,"seconds":8,"cue":"Top up"},
          {"target_dg":0,"seconds":22},
          {"target_dg":1500,"seconds":6,"cue":"Top up"},
          {"target_dg":0,"seconds":24},
          {"target_dg":1800,"seconds":6,"cue":"Last 30 g"}
        ],
        "notes": "Hook both tabs over a tall mug so the bag clears the coffee below. Level the grounds and tare. Pour just off the boil, leaving 5 mm of space below the rim. Wait if the bag is slow to empty. At about 2:30-3:00, stop recording, lift the bag out and stir.",
        "prep": {"brewer":"Hanging paper drip bag, 12 g, and a tall mug","grind":"Pre-ground in the bag","temperature_c":100}
      }
    }
  }
];
