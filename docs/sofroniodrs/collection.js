const brewCollection = {
  "title": "SofronioDRS | Filter and lever collection",
  "pour_over": [
    {
      "group": "Pour-over dripper", "categories": ["cone","flat"],
      "source": "https://bluebottlecoffee.com/us/eng/brew-guides/pour-over",
      "adaptation": "Blue Bottle Coffee, Pour Over. Selected 22 g and 94 C from 20-27 g and 195-205 F. Pour times are published.",
      "photo": {
        "file": "spiral-350.webp",
        "subject": "Kettle pouring into a filter cone on a glass server",
        "source": "https://pxhere.com/en/photo/1488461",
        "credit": "rawpixel.com",
        "license": "CC0-1.0",
        "license_url": "https://pxhere.com/en/license"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Spiral 350",
          "dose_dg": 220,
          "timing": "time",
          "steps": [
            {"target_dg":500,"seconds":10,"cue":"Bloom in circles"},
            {"target_dg":0,"seconds":30,"cue":"Let bloom"},
            {"target_dg":1500,"seconds":10,"cue":"Spiral out and in"},
            {"target_dg":0,"seconds":20},
            {"target_dg":2500,"seconds":10,"cue":"Spiral out and in"},
            {"target_dg":0,"seconds":20},
            {"target_dg":3500,"seconds":10,"cue":"Final spiral"}
          ],
          "notes": "Level the bed. Spiral from the centre out and back, three laps each way for the bloom and five each way after that. Let the last pour drain. Expect 2:30-3:30 overall. Adapted from Blue Bottle Coffee.",
          "prep": {
            "brewer": "Paper pour-over dripper",
            "grind": "Medium",
            "temperature_c": 94
          }
        }
      }
    },
    {
      "group": "Kalita Wave", "categories": ["flat"],
      "source": "https://onyxcoffeelab.com/pages/brew-guides",
      "adaptation": "Onyx Coffee Lab, Southern Weather. Published starts, cumulative totals, grind and 200 F. Pour lengths added for the graph.",
      "photo": {
        "file": "wave-300.webp",
        "subject": "Steel Wave dripper with a fluted paper filter over a glass server",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Wave 185",
          "dose_dg": 250,
          "timing": "time",
          "steps": [
            {"target_dg":400,"seconds":8,"cue":"Bloom"},
            {"target_dg":0,"seconds":22},
            {"target_dg":1200,"seconds":12,"cue":"Centre pour"},
            {"target_dg":0,"seconds":8},
            {"target_dg":1800,"seconds":10,"cue":"Spiral"},
            {"target_dg":0,"seconds":10},
            {"target_dg":2400,"seconds":10,"cue":"Spiral"},
            {"target_dg":0,"seconds":10},
            {"target_dg":3000,"seconds":10,"cue":"Final spiral"}
          ],
          "notes": "A short, concentrated brew for Onyx Southern Weather. Wet the bed evenly, go straight down the middle at 0:30, then switch to circles. Rest after each target. Aim for drawdown near 2:30. Pour speeds are suggestions.",
          "prep": {
            "brewer": "Kalita Wave 185 with wave paper",
            "grind": "650 microns",
            "temperature_c": 93.3
          }
        }
      }
    },
    {
      "group": "Origami", "categories": ["cone"],
      "source": "https://onyxcoffeelab.com/pages/brew-guides",
      "adaptation": "Onyx Coffee Lab, Tropical Weather. Published starts, totals, grind and 200 F. Added a 5 g/s pace.",
      "photo": {
        "file": "origami-250.webp",
        "subject": "Coral Origami dripper in a wooden holder on a glass server",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Origami Cone",
          "dose_dg": 150,
          "timing": "time",
          "steps": [
            {"target_dg":500,"seconds":10,"cue":"Bloom"},
            {"target_dg":0,"seconds":20},
            {"target_dg":1500,"seconds":20,"cue":"Centre pour"},
            {"target_dg":0,"seconds":40,"cue":"Let drain"},
            {"target_dg":2500,"seconds":20,"cue":"Finish in circles"}
          ],
          "notes": "Use a cone filter, not wave paper. Saturate the coffee, then pour into the centre at 0:30. Leave the bed alone until 1:30 and finish in circles. Allow about 3:00 overall. Onyx Tropical Weather, with suggested pour speeds.",
          "prep": {
            "brewer": "Origami with cone paper",
            "grind": "530 microns",
            "temperature_c": 93.3
          }
        }
      }
    },
    {
      "group": "Chemex", "categories": ["cone"],
      "source": "https://cdn.shopify.com/s/files/1/0550/4119/6267/files/ChemexCombined_1125.pdf?v=1764614585",
      "adaptation": "George Howell Coffee, Chemex guide p. 1. Selected 26 g within 25-28 g, 95 C within 201-205 F. Used the three-cup equipment list and four timed pours.",
      "photo": {
        "file": "chemex-390.webp",
        "subject": "Three-cup Chemex with a folded paper filter and wooden collar",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Chemex 3-Cup",
          "dose_dg": 260,
          "timing": "time",
          "steps": [
            {"target_dg":1000,"seconds":15,"cue":"Wet the whole bed"},
            {"target_dg":0,"seconds":45},
            {"target_dg":2000,"seconds":15,"cue":"Circle out"},
            {"target_dg":0,"seconds":45},
            {"target_dg":3000,"seconds":15,"cue":"Circle out"},
            {"target_dg":0,"seconds":45},
            {"target_dg":3900,"seconds":15,"cue":"Finish at 390 g"}
          ],
          "notes": "Face the thick fold toward the spout. Rinse, empty the brewer and level the grounds. Pour once a minute, starting in the middle and circling out over any dry grounds. Let the coffee drain until about 4:00. George Howell Coffee, three-cup brewer.",
          "prep": {
            "brewer": "Chemex 3-cup, folded paper",
            "grind": "Medium",
            "temperature_c": 95
          }
        }
      }
    },
    {
      "group": "Chemex", "categories": ["cone"],
      "source": "https://cdn.shopify.com/s/files/1/0550/4119/6267/files/ChemexCombined_1125.pdf?v=1764614585",
      "adaptation": "George Howell Coffee, Chemex guide p. 3. Selected 52 g within 50-57 g and 95 C within 201-205 F. Used the three explicit pours. The guide gives conflicting finish times; no drain deadline.",
      "photo": {
        "file": "chemex-780.webp",
        "subject": "Gooseneck kettle pouring into a Chemex beside two cups",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Chemex for Two",
          "dose_dg": 520,
          "timing": "time",
          "steps": [
            {"target_dg":2600,"seconds":30,"cue":"Spiral out"},
            {"target_dg":0,"seconds":30},
            {"target_dg":5200,"seconds":30,"cue":"Cover dry spots"},
            {"target_dg":0,"seconds":60,"cue":"Let the bed drain"},
            {"target_dg":7800,"seconds":30,"cue":"Final spiral"}
          ],
          "notes": "Place the thick fold over the spout. Rinse the paper and discard the rinse. Cover dry patches as you spiral out. The longer pause after pour two is intentional. Wait for the bed to drain before serving. George Howell Coffee, six-cup brewer for two.",
          "prep": {
            "brewer": "Chemex 6-cup, folded paper",
            "grind": "Medium",
            "temperature_c": 95
          }
        }
      }
    },
    {
      "group": "Hario V60", "categories": ["cone"],
      "source": "https://counterculturecoffee.com/pages/quick-easy-v60",
      "adaptation": "Counter Culture Coffee, Hario V60. Timed version of the 30 s cadence: 0:30 from first water, 100 g repeats after 200 g. Pour lengths added. 200 F converted to Celsius.",
      "photo": {
        "file": "v60-500.webp",
        "subject": "Red V60 on a glass coffee pot",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "V60 for Two",
          "dose_dg": 300,
          "timing": "time",
          "steps": [
            {"target_dg":600,"seconds":10,"cue":"Bloom evenly"},
            {"target_dg":0,"seconds":20},
            {"target_dg":2000,"seconds":20,"cue":"Circle over the bed"},
            {"target_dg":0,"seconds":10},
            {"target_dg":3000,"seconds":15,"cue":"Circle pour"},
            {"target_dg":0,"seconds":15},
            {"target_dg":4000,"seconds":15,"cue":"Circle pour"},
            {"target_dg":0,"seconds":15},
            {"target_dg":5000,"seconds":15,"cue":"Final circle"}
          ],
          "notes": "Rinse the paper, discard the water and level the grounds. Wet the whole bed. After the bloom, pour in circles as the level falls about 1 cm. Expect the last drips around 3:30-4:00. Based on Counter Culture Coffee. The pour speeds are suggestions.",
          "prep": {
            "brewer": "Hario V60 02 with cone paper",
            "grind": "Medium-fine",
            "temperature_c": 93.3
          }
        }
      }
    },
    {
      "group": "Hario Switch", "categories": ["cone","valve"],
      "source": "https://coffeechronicler.com/hario-switch/",
      "adaptation": "The Coffee Chronicler, standard 20 g / 320 ml version. Valve actions at 0:45 and 2:00. Added grind, temperature, two 25 s paces and a 5 s release cue, not a drain deadline.",
      "photo": {
        "file": "switch-320.webp",
        "subject": "Glass Switch dripper with a black base and white release lever",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Switch Hybrid",
          "dose_dg": 200,
          "timing": "time",
          "steps": [
            {"target_dg":1600,"seconds":25,"cue":"Open: pour half"},
            {"target_dg":0,"seconds":20,"cue":"Leave open"},
            {"target_dg":3200,"seconds":25,"cue":"Close, then pour"},
            {"target_dg":0,"seconds":50,"cue":"Steep closed"},
            {"target_dg":0,"seconds":5,"cue":"Open valve now"}
          ],
          "notes": "Start OPEN with the server and brewer together on the scale. Close the valve at 0:45, then add the other half. At 2:00 reopen it fully. Expect the last drips around 2:45-3:15. The Coffee Chronicler's standard hybrid method, with suggested grind, heat and pace.",
          "prep": {
            "brewer": "Hario Switch 02 or 03",
            "grind": "Medium (starting point)",
            "temperature_c": 94
          }
        }
      }
    },
    {
      "group": "Pour-over dripper", "categories": ["cone","flat"],
      "ice_g": 165,
      "source": "https://counterculturecoffee.com/pages/quick-easy-iced-coffee",
      "adaptation": "Counter Culture Coffee, Flash Brew. 200 F. Chose 0:30 from first water, 100 g repeats then a 35 g top-up, paced at 5 g/s. Ice plus hot water = 500 g.",
      "photo": {
        "file": "flash-335.webp",
        "subject": "White dripper brewing directly over ice in a glass server",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Flash Brew",
          "dose_dg": 300,
          "timing": "time",
          "steps": [
            {"target_dg":300,"seconds":6,"cue":"Bloom across bed"},
            {"target_dg":0,"seconds":24},
            {"target_dg":1000,"seconds":14,"cue":"Circle pour"},
            {"target_dg":0,"seconds":16},
            {"target_dg":2000,"seconds":20,"cue":"Circle pour"},
            {"target_dg":0,"seconds":10},
            {"target_dg":3000,"seconds":20,"cue":"Circle pour"},
            {"target_dg":0,"seconds":10},
            {"target_dg":3350,"seconds":7,"cue":"Last 35 g"}
          ],
          "notes": "Rinse the paper and empty the server. Add 165 g ice to the server BEFORE tare. The guide counts only the 335 g of hot water. Bloom, then pour in circles. Let it drain and swirl to chill. Serve over fresh ice. Counter Culture Coffee, with suggested pour speeds.",
          "prep": {
            "brewer": "Pour-over dripper and ice-filled server",
            "grind": "Medium-fine",
            "temperature_c": 93.3
          }
        }
      }
    },
    {
      "group": "Orea V3", "categories": ["flat"],
      "source": "https://www.orea.uk/guides-v3",
      "adaptation": "Orea V3, The Wide. Used the guide's standard 5 g/s and fixed the suggested starts.",
      "photo": {
        "file": "orea-wide.webp",
        "subject": "Wide translucent Orea dripper with a black base",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Orea V3 Wide",
          "dose_dg": 100,
          "timing": "time",
          "steps": [
            {"target_dg":500,"seconds":10,"cue":"Spiral bloom"},
            {"target_dg":0,"seconds":50},
            {"target_dg":1250,"seconds":15,"cue":"Circle then centre"},
            {"target_dg":0,"seconds":45},
            {"target_dg":2000,"seconds":15,"cue":"Circle then centre"}
          ],
          "notes": "Use a room-temperature brewer. This is a 1:20 brew. After the bloom, start each pour in circles and move to the centre halfway through. Let the fine bed drain; 3:30-4:30 is typical. Based on Orea's The Wide.",
          "prep": {
            "brewer": "Orea V3, flat paper fitted with Negotiator",
            "grind": "Fine (C40: 14-17 clicks)",
            "temperature_c": 96
          }
        }
      }
    },
    {
      "group": "Orea V3", "categories": ["flat"],
      "ice_g": 140,
      "source": "https://www.orea.uk/guides-v3",
      "adaptation": "Orea V3, The Ice. Used the guide's standard 5 g/s and fixed the suggested starts. Ice plus hot water = 300 g.",
      "photo": {
        "file": "orea-ice.webp",
        "subject": "Clear Orea dripper on an orange base over a server filled with ice",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Orea V3 Ice",
          "dose_dg": 180,
          "timing": "time",
          "steps": [
            {"target_dg":400,"seconds":8,"cue":"Gentle spiral"},
            {"target_dg":0,"seconds":32},
            {"target_dg":800,"seconds":8,"cue":"Gentle spiral"},
            {"target_dg":0,"seconds":12},
            {"target_dg":1200,"seconds":8,"cue":"Gentle spiral"},
            {"target_dg":0,"seconds":12},
            {"target_dg":1600,"seconds":8,"cue":"Final spiral"}
          ],
          "notes": "Put 140 g ice in the empty server BEFORE tare. Only hot water counts toward the 160 g target. Pour four gentle spirals. After drawdown, around 1:40-2:20, stir the drink over the ice to chill quickly. Based on Orea's The Ice.",
          "prep": {
            "brewer": "Orea V3 with wave paper",
            "grind": "Medium (C40: 22-24 clicks)",
            "temperature_c": 94
          }
        }
      }
    },
    {
      "group": "Orea V3", "categories": ["flat"],
      "source": "https://www.orea.uk/guides-v3",
      "adaptation": "Orea V3, The Fine. Used the standard 5 g/s for one uninterrupted pour, with the technique change in the cue.",
      "photo": {
        "file": "orea-fine.webp",
        "subject": "Overhead view of water pouring into a fluted filter in an Orea dripper",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Orea V3 Fine",
          "dose_dg": 120,
          "timing": "time",
          "steps": [
            {"target_dg":2000,"seconds":40,"cue":"Circle to 50 g, then centre"}
          ],
          "notes": "One continuous pour, no bloom pause. Circle gently for the first 50 g, then keep the stream in the centre up to 200 g. Let it drain; aim to finish within 2:00. Based on Orea's The Fine.",
          "prep": {
            "brewer": "Orea V3 with wave paper",
            "grind": "Fine (C40: 15-18 clicks)",
            "temperature_c": 94
          }
        }
      }
    },
    {
      "group": "Orea V4", "categories": ["flat"],
      "source": "https://www.orea.uk/guides-v4",
      "adaptation": "Orea V4, Easy Does It (one cup). Used the guide's standard 5 g/s and fixed the suggested starts for the Narrow / Fast combination.",
      "photo": {
        "file": "orea-v4.webp",
        "subject": "Black Orea V4 brewing into a glass server",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Orea V4 Easy",
          "dose_dg": 160,
          "timing": "time",
          "steps": [
            {"target_dg":600,"seconds":12,"cue":"Spiral bloom"},
            {"target_dg":0,"seconds":28},
            {"target_dg":1100,"seconds":10,"cue":"Spiral"},
            {"target_dg":0,"seconds":25},
            {"target_dg":1600,"seconds":10,"cue":"Spiral"},
            {"target_dg":0,"seconds":20},
            {"target_dg":2100,"seconds":10,"cue":"Spiral"},
            {"target_dg":0,"seconds":20},
            {"target_dg":2600,"seconds":10,"cue":"Final spiral"}
          ],
          "notes": "Fit the flat paper and wet it with cold water. Do not preheat. Spiral over the bed, pausing between pulses until the water has almost receded into the grounds. Allow about 2:30-3:00 overall. Based on Orea's Easy Does It.",
          "prep": {
            "brewer": "Orea V4 Narrow, Fast bottom, flat paper and Negotiator",
            "grind": "Medium-coarse (C40: 22-26 clicks)",
            "temperature_c": 94
          }
        }
      }
    },
    {
      "group": "Orea Z1", "categories": ["disc","diffuser"],
      "source": "https://www.orea.uk/guides-z1",
      "adaptation": "Dara from Madrid, The Dara for the Orea Z1. Both the 12 g and 18 g pours follow the published targets. The timer uses the suggested starts and Orea's usual 5 g/s.",
      "photo": {
        "file": "z1-dara.webp",
        "subject": "A clear Z1 dripping into a glass server against blue tiles",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Z1 Dara",
          "dose_dg": 120,
          "timing": "time",
          "cover": {"icon":"flat","color":"iris"},
          "steps": [
            {"target_dg":400,"seconds":8,"cue":"Spiral bloom"},
            {"target_dg":0,"seconds":32,"cue":"Watch the bed"},
            {"target_dg":900,"seconds":10,"cue":"Spiral"},
            {"target_dg":0,"seconds":30,"cue":"Watch the bed"},
            {"target_dg":1500,"seconds":12,"cue":"Spiral"},
            {"target_dg":0,"seconds":28,"cue":"Watch the bed"},
            {"target_dg":2000,"seconds":10,"cue":"Final spiral"}
          ],
          "notes": "Use a dry disc at room temperature. No Switch needed. Pour four spirals through the Melodrip at about 5 g/s. Start the next pour when the water nearly reaches the bed, even if the timer is ahead. Allow 2:30-3:00 including drawdown.",
          "prep": {
            "brewer": "Orea Z1, Z1 paper disc and Melodrip",
            "grind": "Medium (C40: 20-24 clicks)",
            "temperature_c": 94
          }
        }
      }
    },
    {
      "group": "Orea Z1", "categories": ["disc","diffuser"],
      "source": "https://www.orea.uk/guides-z1",
      "adaptation": "Orea Z1, Easy Does It. The five pours share the V4 schedule but use the Z1 disc, Melodrip and hotter water. Orea suggests 18 g for more fermented coffees. Starts are approximate, at 5 g/s.",
      "photo": {
        "file": "z1-easy.webp",
        "subject": "A gooseneck kettle pouring over a Melodrip and Z1 on a green mug",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Z1 Easy Does It",
          "dose_dg": 160,
          "timing": "time",
          "cover": {"icon":"flat","color":"teal"},
          "steps": [
            {"target_dg":600,"seconds":12,"cue":"Spiral bloom"},
            {"target_dg":0,"seconds":28,"cue":"Watch the bed"},
            {"target_dg":1100,"seconds":10,"cue":"Spiral 50 g"},
            {"target_dg":0,"seconds":25,"cue":"Watch the bed"},
            {"target_dg":1600,"seconds":10,"cue":"Spiral 50 g"},
            {"target_dg":0,"seconds":20,"cue":"Watch the bed"},
            {"target_dg":2100,"seconds":10,"cue":"Spiral 50 g"},
            {"target_dg":0,"seconds":20,"cue":"Watch the bed"},
            {"target_dg":2600,"seconds":10,"cue":"Final 50 g"}
          ],
          "notes": "Start with a dry disc and no preheat. No Switch needed. Spiral through the Melodrip at about 5 g/s. After the 60 g bloom, add 50 g four times. Let the water fall close to the bed between pours. Aim for 2:30-3:00 including drawdown.",
          "prep": {
            "brewer": "Orea Z1, Z1 paper disc and Melodrip",
            "grind": "Medium-coarse (C40: 22-26 clicks)",
            "temperature_c": 96
          }
        }
      }
    },
    {
      "group": "Orea Z1", "categories": ["disc","diffuser"],
      "source": "https://www.orea.uk/guides-z1",
      "adaptation": "Orea Z1, Lazy Sunday. Timed at the suggested starts and 5 g/s. The stronger dose follows Orea's suggestion to add 2 g of coffee and grind coarser.",
      "photo": {
        "file": "z1-sunday.webp",
        "subject": "A clear Z1 on a yellow ribbed mug beside a rain-streaked window",
        "credit": "AI-generated illustration"
      },
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Z1 Lazy Sunday",
          "dose_dg": 150,
          "timing": "time",
          "cover": {"icon":"flat","color":"amber"},
          "steps": [
            {"target_dg":500,"seconds":10,"cue":"Spiral bloom"},
            {"target_dg":0,"seconds":30,"cue":"Watch the bed"},
            {"target_dg":1500,"seconds":20,"cue":"Spiral 100 g"},
            {"target_dg":0,"seconds":45,"cue":"Watch the bed"},
            {"target_dg":2500,"seconds":20,"cue":"Final 100 g"}
          ],
          "notes": "Fit the dry disc. No preheat or Switch needed. Spiral through the Melodrip at about 5 g/s. Bloom with 50 g, then add 100 g twice. Follow the water level more than the clock: pour again just before the bed appears. Allow 2:30-3:00 including drawdown.",
          "prep": {
            "brewer": "Orea Z1, Z1 paper disc and Melodrip",
            "grind": "Medium (C40: 20-24 clicks)",
            "temperature_c": 96
          }
        }
      }
    },
    { "group": "Orea Z1", "categories": ["disc","valve","diffuser"],
      "source": "https://www.orea.uk/guides-z1",
      "size_note": "Micro uses the full chamber with the valve closed. For a larger cup without the Switch adapter, try Z1 Dara.",
      "adaptation": "Orea Z1, The Micro. Uses the standard 5 g/s bloom, the specified slow 150 g pour and the two valve changes. Added a 5 s release cue.",
      "photo": {"file":"z1-micro.webp","subject":"Water falling through a Melodrip into a compact Z1 on a black Switch base","credit":"AI-generated illustration"},
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Z1 Micro", "dose_dg": 100, "timing": "time",
          "cover": {"icon":"flat","color":"mint"},
          "steps": [
            {"target_dg":200,"seconds":4,"cue":"Open: bloom"},
            {"target_dg":0,"seconds":36,"cue":"Leave open"},
            {"target_dg":1700,"seconds":50,"cue":"Close: spiral"},
            {"target_dg":0,"seconds":30,"cue":"Steep closed"},
            {"target_dg":0,"seconds":5,"cue":"Open valve now"}
          ],
          "notes": "Seat the dry paper and fit the Melodrip dish before tare. Pour through the dish, not directly on the bed. Start OPEN. At 0:40 close the valve and feed in the remaining 150 g slowly. Open at 2:00 for drawdown. Expect 2:30-3:00 overall.",
          "prep": {"brewer":"Orea Z1, Switch adapter, Z1 paper and Melodrip","grind":"Medium (C40: 20-24 clicks)","temperature_c":95}
        }
      }
    },
    { "group": "Hario V60", "categories": ["cone"],
      "source": "https://www.hario-usa.com/blogs/recipes-and-more-from-friends/v60-recipe-with-camber-coffee",
      "adaptation": "Gloria Baldwin, Camber Coffee via Hario USA. Published weights, starts and 15 s middle pour. Suggested 94 C, 10 s to wet the bed and 5 g/s for the last pour.",
      "photo": {"file":"v60-camber.webp","subject":"White V60 and glass server by a coastal cafe window","credit":"AI-generated illustration"},
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Camber V60", "dose_dg": 200, "timing": "time",
          "cover": {"icon":"cone","color":"teal"},
          "steps": [
            {"target_dg":600,"seconds":10,"cue":"Wet all grounds"},
            {"target_dg":0,"seconds":20,"cue":"Let bloom"},
            {"target_dg":2000,"seconds":15,"cue":"Brisk pour"},
            {"target_dg":0,"seconds":15,"cue":"Let level fall"},
            {"target_dg":3450,"seconds":29,"cue":"Steady finish"}
          ],
          "notes": "Gloria Baldwin suggests this for anaerobically processed coffees. Bloom with 60 g. At 0:30 add 140 g in 15 seconds. At 1:00 pour the last 145 g. Aim for drawdown at 3:00-3:15.",
          "prep": {"brewer":"Hario V60 02, cone paper","grind":"Medium-fine","temperature_c":94}
        }
      }
    },
    { "group": "Hario Switch", "categories": ["cone","valve"],
      "source": "https://www.hario-usa.com/blogs/recipes-and-more-from-friends/v60-switch-recipe-with-partners-coffee",
      "adaptation": "Cary Wong, Partners Coffee via Hario USA. Published weights, starts and valve times. Suggested 94 C and a 20 s last pour after 2 s to close. The final 5 s cue is for removal.",
      "photo": {"file":"switch-partners.webp","subject":"Glass Switch and its white lever on a turquoise stoneware mug","credit":"AI-generated illustration"},
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Partners Switch", "dose_dg": 150, "timing": "time",
          "cover": {"icon":"cone","color":"rose"},
          "steps": [
            {"target_dg":300,"seconds":10,"cue":"Open: bloom"},
            {"target_dg":0,"seconds":30,"cue":"Leave open"},
            {"target_dg":1400,"seconds":15,"cue":"Pour with valve open"},
            {"target_dg":0,"seconds":20,"cue":"Leave open"},
            {"target_dg":2400,"seconds":22,"cue":"Close, then pour"},
            {"target_dg":0,"seconds":53,"cue":"Steep closed"},
            {"target_dg":0,"seconds":90,"cue":"Open and drain"},
            {"target_dg":0,"seconds":5,"cue":"Close and remove"}
          ],
          "notes": "Keep the Switch and server together on the scale. Start OPEN for the bloom and second pour. At 1:15 close the valve and pour to 240 g. At 2:30 open to drain. At 4:00 close the valve and remove the dripper.",
          "prep": {"brewer":"Hario Switch 02, cone paper","grind":"Medium-fine","temperature_c":94}
        }
      }
    },
    { "group": "Kalita Wave", "categories": ["flat"],
      "source": "https://onyxcoffeelab.com/pages/brew-guides",
      "adaptation": "Onyx Coffee Lab, Monarch. Published 200 F, grind, pour starts and targets. Pour speeds are suggested, with a faster spiral at 0:30.",
      "photo": {"file":"wave-monarch.webp","subject":"Steel Wave dripper and pleated paper in warm light above a glass server","credit":"AI-generated illustration"},
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Monarch Wave", "dose_dg": 250, "timing": "time",
          "cover": {"icon":"flat","color":"plum"},
          "steps": [
            {"target_dg":500,"seconds":10,"cue":"Bloom"},
            {"target_dg":0,"seconds":20,"cue":"Let bloom"},
            {"target_dg":1600,"seconds":12,"cue":"Heavy spiral"},
            {"target_dg":0,"seconds":3},
            {"target_dg":2200,"seconds":12,"cue":"Spiral"},
            {"target_dg":0,"seconds":8},
            {"target_dg":2800,"seconds":12,"cue":"Spiral"},
            {"target_dg":0,"seconds":13},
            {"target_dg":3400,"seconds":12,"cue":"Spiral"},
            {"target_dg":0,"seconds":18},
            {"target_dg":4000,"seconds":12,"cue":"Final spiral"}
          ],
          "notes": "For Onyx Monarch, a darker roast. Bloom with 50 g. At 0:30 pour a brisk spiral to 160 g. From 0:45 add 60 g at a time, pausing between spirals. Aim to finish draining at 3:30.",
          "prep": {"brewer":"Kalita Wave 185 with wave paper","grind":"600 microns","temperature_c":93.3}
        }
      }
    },
    { "group": "Kalita Wave", "categories": ["flat"], "ice_after_g": 140,
      "source": "https://kurasu.kyoto/blogs/recipe/new-kalita-wave-iced-coffee-recipe",
      "adaptation": "Runatsu, Kurasu Kyoto. Published coffee, water, ice, temperature and pour starts. The 15 s pours are suggestions within the 30 s intervals.",
      "photo": {"file":"wave-iced.webp","subject":"Iced coffee beside a Kalita Wave and white paper on a blue tiled counter","credit":"AI-generated illustration"},
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Wave on Ice", "dose_dg": 160, "timing": "time",
          "cover": {"icon":"flat","color":"blue"},
          "steps": [
            {"target_dg":500,"seconds":15,"cue":"Small centre circles"},
            {"target_dg":0,"seconds":15,"cue":"Let drain"},
            {"target_dg":1000,"seconds":15,"cue":"Small centre circles"},
            {"target_dg":0,"seconds":15,"cue":"Let drain"},
            {"target_dg":1500,"seconds":15,"cue":"Small centre circles"}
          ],
          "notes": "Brew into an empty server. Pour slowly in small circles around the centre, not spirals. Allow 1:37-1:40 for drawdown. Pour the coffee over 140 g ice in a separate glass after brewing and stir until cold.",
          "prep": {"brewer":"Kalita Wave, fluted paper","grind":"Medium-coarse (Fellow Ode: 8.2)","temperature_c":90}
        }
      }
    },
    { "group": "Origami", "categories": ["cone","flat"], "ice_after_g": 150,
      "source": "https://kurasu.kyoto/blogs/recipe/new-origami-dripper-iced-coffee-recipe",
      "adaptation": "Mishima, Kurasu Kyoto. Uses the published spiral pours, temperature and 150 g of ice added to the server after drawdown.",
      "photo": {"file":"origami-iced.webp","subject":"Pale green pleated Origami beside a glass server of iced coffee","credit":"AI-generated illustration"},
      "document": {
        "format": "openscale.drs-recipe/v2",
        "recipe": {
          "name": "Origami on Ice", "dose_dg": 130, "timing": "time",
          "cover": {"icon":"cone","color":"blue"},
          "steps": [
            {"target_dg":400,"seconds":10,"cue":"Spiral"},
            {"target_dg":0,"seconds":30,"cue":"Let bloom"},
            {"target_dg":900,"seconds":10,"cue":"Spiral"},
            {"target_dg":0,"seconds":30,"cue":"Let drain"},
            {"target_dg":1400,"seconds":10,"cue":"Final spiral"}
          ],
          "notes": "Try cone paper for blends or Kalita Wave paper for single origins. Brew into an empty server. Pour three 10 s spirals. Let drain until about 1:45-2:00. Add 150 g ice to the server after brewing and stir to chill.",
          "prep": {"brewer":"Origami, cone or Kalita Wave paper","grind":"Medium (Fellow Ode: 6.1)","temperature_c":91}
        }
      }
    }
  ],
  "espresso": [
    {
      "name": "Robot Classic",
      "pace_s": 30,
      "settings": {
        "espresso": 16,
        "ratio": 2,
        "enabled": true
      },
      "target_g": 32,
      "prep": {
        "brewer": "Cafelat Robot, professional basket",
        "grind": "Fresh espresso grind"
      },
      "notes": "Level, tamp evenly and seat the screen. Add just-boiled water to 5-8 mm below the rim. Ease into the puck until beads appear, about 5-10 s. In one continuous press, work up to 6-7 bar if gauged. Aim for 32 g in the cup. Cafelat suggests 25-35 s as a dial-in reference.",
      "sources": [
        "https://www.cafelat.co.uk/blogs/cafelat-robot-manual/robot-tips",
        "https://www.cafelat.co.uk/blogs/cafelat-robot-manual/robot-basket"
      ],
      "adaptation": "Cafelat's published starting dose, target and technique. The time is a guide, not a programmed stop.",
      "photo": {
        "file": "robot-16.webp",
        "subject": "Mint green Cafelat Robot pulling espresso into a ceramic cup",
        "credit": "AI-generated illustration"
      }
    },
    {
      "name": "Robot Light",
      "pace_s": 30,
      "settings": {
        "espresso": 18,
        "ratio": 2.5,
        "enabled": true
      },
      "target_g": 45,
      "prep": {
        "brewer": "Cafelat Robot, professional basket",
        "grind": "Fresh espresso grind"
      },
      "notes": "For a light roast, warm the basket and portafilter first. Dry, dose, tamp and seat the screen. Add just-boiled water to 5-8 mm below the rim. Press gently until beads form, about 5-10 s, then build smoothly toward 6-7 bar. Stop at 45 g in the cup.",
      "sources": [
        "https://www.cafelat.co.uk/blogs/cafelat-robot-manual/robot-tips",
        "https://www.cafelat.co.uk/blogs/cafelat-robot-manual/how-to-use",
        "https://flairespresso.com/blogs/espresso-guide/brew-ratios"
      ],
      "adaptation": "Adaptation, not a Cafelat formula. Selected 18 g from Cafelat's range and 1:2.5 from Flair's traditional range. Cafelat suggests preheating for light roasts. Pace uses the general Robot 25-35 s range, not a light-roast timing.",
      "photo": {
        "file": "robot-light.webp",
        "subject": "Cream Cafelat Robot pulling espresso into a small glass",
        "credit": "AI-generated illustration"
      }
    },
    {
      "name": "Robot Pre-ground",
      "pace_s": 30,
      "settings": {
        "espresso": 14,
        "ratio": 2,
        "enabled": true
      },
      "target_g": 28,
      "prep": {
        "brewer": "Cafelat Robot, pressurised basket with spouts",
        "grind": "Pre-ground espresso, not instant"
      },
      "notes": "Fit the spouts required for the pressurised basket. Weigh 14 g rather than relying on scoop volume. Tamp level, seat the screen and fill with just-boiled water to 5-8 mm below the rim. Lower the arms smoothly without pumping. Stop at a combined 28 g in one cup.",
      "sources": [
        "https://www.cafelat.co.uk/blogs/cafelat-robot-manual/robot-basket",
        "https://www.cafelat.co.uk/blogs/cafelat-robot-manual/how-to-use",
        "https://www.cafelat.co.uk/blogs/cafelat-robot-manual/robot-tips"
      ],
      "adaptation": "Adaptation for the optional pressurised basket. Two nominal 7 g scoops, weighed, with Cafelat's starting ratio. Not a published 14 g / 28 g pairing. Pace uses the general Robot 25-35 s range, not a basket-specific timing.",
      "photo": {
        "file": "robot-ground.webp",
        "subject": "Red Cafelat Robot pouring two streams of espresso into a cup",
        "credit": "AI-generated illustration"
      }
    },
    {
      "name": "Flair 58 Double",
      "pace_s": 32.5,
      "settings": {
        "espresso": 18,
        "ratio": 2,
        "enabled": true
      },
      "target_g": 36,
      "prep": {
        "brewer": "Flair 58, 2023 valve plunger model",
        "grind": "Fresh espresso grind"
      },
      "notes": "Preheat the head and portafilter. Tamp level, place the puck screen and fill the head with boiled water per the valve-plunger guide. Build pressure gradually. Aim for 6-9 bar and roughly 30-35 s, stopping at 36 g in the cup. Never force a stalled lever.",
      "sources": [
        "https://cdn.shopify.com/s/files/1/0983/8097/2334/files/flair_58_2023_brew_guide_feb_2023_v4_web_0930537d-e313-4f83-a544-33ab56b5983c.pdf?v=1784670836",
        "https://flairespresso.com/blogs/espresso-guide/brew-ratios"
      ],
      "adaptation": "Flair 58 brew guide p. 3 gives dose, pressure and timing. Selected a 1:2 traditional ratio from Flair's ratio guide.",
      "photo": {
        "file": "flair-58.webp",
        "subject": "Black Flair 58 with a wooden handle pulling a double espresso",
        "credit": "AI-generated illustration"
      }
    },
    {
      "name": "Flair PRO2 Lungo",
      "pace_s": 40,
      "settings": {
        "espresso": 20,
        "ratio": 3,
        "enabled": true
      },
      "target_g": 60,
      "prep": {
        "brewer": "Flair PRO 2",
        "grind": "Fresh espresso grind"
      },
      "notes": "Preheat the cylinder. Distribute, tamp and place the screen. Fill the chamber per the PRO 2 guide. Build pressure gently, then keep the pull smooth at 6-9 bar. Weigh the long shot: 60 g is an approximate upper yield, not a reason to force the lever past its travel.",
      "sources": [
        "https://flairespresso.com/blogs/espresso-guide/brew-ratios",
        "https://flairespresso.com/blogs/espresso-guide/advanced-brewing",
        "https://flairespresso.com/blogs/espresso-guide/before-brewing"
      ],
      "adaptation": "Flair's 20 g / approximately 60 g PRO 2 example. The actual yield can be lower because the puck retains water. Pace uses Flair's general 35-45 s range, not a lungo-specific timing.",
      "photo": {
        "file": "flair-pro2.webp",
        "subject": "Black and copper Flair PRO 2 extracting espresso into a glass",
        "credit": "AI-generated illustration"
      }
    },
    {
      "name": "Flair PRO3 Short",
      "settings": {
        "espresso": 16,
        "ratio": 1.5,
        "enabled": true
      },
      "target_g": 24,
      "prep": {
        "brewer": "Flair PRO 3",
        "grind": "Fresh espresso grind"
      },
      "notes": "Tamp evenly, add the screen and fill the cylinder with just-boiled water as directed. Raise pressure gradually into the gauge's espresso zone. End the short pull at 24 g. Hold the lever under control as pressure falls; never release it abruptly.",
      "sources": [
        "https://flairespresso.com/wp-content/uploads/2024/10/pro_3_2024_manual_july_2024_v4_web.pdf",
        "https://flairespresso.com/blogs/espresso-guide/brew-ratios"
      ],
      "adaptation": "Adaptation. Selected 16 g from the PRO 3 guide's 15-17 g range and 1:1.5 from Flair's ristretto range. No full-shot time imposed on a short pull.",
      "photo": {
        "file": "flair-pro3.webp",
        "subject": "Ivory and copper Flair PRO 3 pulling espresso into a black cup",
        "credit": "AI-generated illustration"
      }
    }
  ]
};
