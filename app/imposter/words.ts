const lists = {
  Food: `
    Pizza: Sharing | Sushi: Precise | Pancakes: Weekend | Popcorn: Noisy | Burger: Stacked
    Ice cream: Hurry | Spaghetti: Tangled | Taco: Tuesday | Chocolate: Gift | Avocado: Timing
    Banana: Slippery | Watermelon: Heavy | Pineapple: Controversial | Strawberry: Seeds | Lemon: Wince
    Coconut: Shell | Onion: Emotional | Garlic: Breath | Carrot: Eyesight | Potato: Versatile
    Mushroom: Damp | Corn: Rows | Pumpkin: October | Cheese: Aged | Butter: Spread
    Egg: Fragile | Bacon: Sizzle | Hot dog: Stadium | Sandwich: Layers | Salad: Resolution
    Soup: Sick day | Ramen: Student | Curry: Fragrant | Dumpling: Wrapped | Burrito: Blanket
    Fries: Stolen | Ketchup: Squeeze | Honey: Golden | Peanut butter: Sticky | Cereal: Bowl
    Waffle: Grid | Donut: Hole | Croissant: Flaky | Cookie: Jar | Birthday cake: Wish
    Cupcake: Mini | Marshmallow: Toasted | Bubble tea: Chewy | Coffee: Morning | Lemonade: Stand
  `,
  Animals: `
    Dog: Loyal | Cat: Aloof | Elephant: Remember | Giraffe: Reach | Penguin: Waddle
    Lion: Pride | Tiger: Solitary | Zebra: Crossing | Kangaroo: Pocket | Koala: Sleepy
    Panda: Diplomatic | Polar bear: Camouflage | Wolf: Pack | Fox: Sly | Rabbit: Multiply
    Hamster: Wheel | Squirrel: Hoarder | Hedgehog: Prickly | Skunk: Warning | Raccoon: Garbage
    Beaver: Builder | Otter: Holding hands | Dolphin: Clever | Whale: Enormous | Shark: Fin
    Octopus: Ink | Jellyfish: Drifting | Crab: Sideways | Lobster: Expensive | Seahorse: Upright
    Turtle: Patient | Frog: Leap | Snake: Shed | Crocodile: Lurking | Chameleon: Blend in
    Owl: Wise | Parrot: Repeat | Flamingo: One leg | Peacock: Show-off | Eagle: Soaring
    Pigeon: City | Duck: Pond | Chicken: Why | Cow: Spots | Pig: Muddy
    Sheep: Counting | Horse: Stable | Bee: Busy | Butterfly: Change | Sloth: Slow
  `,
  Places: `
    Beach: Towel | Airport: Waiting | Library: Whisper | Hospital: Visitors | Supermarket: Aisle
    Cinema: Dark | Museum: Don’t touch | Zoo: Enclosure | Aquarium: Glass | Casino: Odds
    Gym: Mirrors | Swimming pool: Chlorine | Playground: Recess | School: Bell | University: Debt
    Prison: Sentence | Courtroom: Oath | Bank: Queue | Post office: Stamps | Police station: Questions
    Fire station: Pole | Church: Sunday | Castle: Moat | Lighthouse: Beacon | Farm: Early
    Barn: Hay | Vineyard: Tasting | Bakery: Smell | Restaurant: Reservation | Nightclub: Bouncer
    Hotel: Lobby | Campsite: Zipper | Amusement park: Screams | Circus: Tent | Stadium: Wave
    Theatre: Curtain | Graveyard: Quiet | Haunted house: Dare | Laundromat: Coins | Gas station: Refill
    Parking lot: Forgotten | Subway station: Underground | Bridge: Connect | Skyscraper: Elevator | Rooftop: View
    Basement: Storage | Space station: Floating | North Pole: Letters | Shopping mall: Food court | Hair salon: Gossip
  `,
  Jobs: `
    Doctor: Handwriting | Dentist: Open wide | Nurse: Shift | Teacher: Apples | Chef: Pressure
    Waiter: Tips | Barista: Misspelled | Firefighter: Siren | Police officer: Badge | Detective: Clues
    Lawyer: Argue | Judge: Robe | Pilot: Altitude | Flight attendant: Trolley | Astronaut: Countdown
    Farmer: Seasons | Fisherman: Exaggerate | Butcher: Cuts | Baker: Dough | Plumber: Leak
    Electrician: Shock | Carpenter: Measure twice | Mechanic: Grease | Architect: Blueprint | Construction worker: Hard hat
    Painter: Canvas | Photographer: Smile | Journalist: Deadline | Actor: Pretend | Singer: Lungs
    Dancer: Rhythm | DJ: Requests | Magician: Sleeve | Clown: Makeup | Comedian: Timing is everything
    Model: Runway | Hairdresser: Small talk | Tattoo artist: Permanent | Tailor: Pins | Librarian: Overdue
    Scientist: Hypothesis | Programmer: Bugs | Accountant: April | Banker: Interest | Real estate agent: Location
    Lifeguard: Whistle | Personal trainer: One more | Babysitter: Bedtime | Taxi driver: Meter | Spy: Undercover
  `,
  Home: `
    Couch: Cushions | Bed: Made | Pillow: Cool side | Blanket: Cozy | Mirror: Reflect
    Toilet: Seat | Shower: Singing | Bathtub: Soak | Toothbrush: Twice daily | Toilet paper: Over or under
    Soap: Bubbles | Towel: Damp spot | Fridge: Light | Oven: Preheat | Microwave: Beep
    Toaster: Pop up | Kettle: Whistling | Blender: Loud | Dishwasher: Loading | Frying pan: Nonstick
    Knife: Sharp | Fork: Prongs | Spoon: Stir | Mug: Handle | Candle: Scent
    Lamp: Shade | Light bulb: Idea | Clock: Hands | Alarm clock: Snooze | Television: Channel
    Remote control: Lost | Vacuum cleaner: Cord | Broom: Witch | Washing machine: Spin | Iron: Creases
    Hanger: Closet | Window: Pane | Curtains: Draw | Door: Knock | Key: Turn
    Doormat: Welcome | Staircase: Creak | Fireplace: Crackle | Ceiling fan: Blades | Bookshelf: Dusty
    Houseplant: Neglected | Picture frame: Crooked | Trash can: Lid | Scissors: Don’t run | Umbrella: Indoors
  `,
  Sports: `
    Soccer: Ninety | Basketball: Bounce | Baseball: Innings | Tennis: Love | Golf: Whisper voices
    Hockey: Missing teeth | Volleyball: Net | Football: Huddle | Rugby: Scrum | Cricket: All day
    Badminton: Feathers | Table tennis: Paddle | Bowling: Rented shoes | Boxing: Bell rings | Wrestling: Pin
    Karate: Belt | Fencing: Mask | Archery: Aim | Swimming: Laps | Diving: Splash
    Surfing: Balance | Skiing: Lodge | Snowboarding: Sideways stance | Figure skating: Judges | Skateboarding: Ramp
    Cycling: Tight shorts | Running: Shoelaces | Marathon: Water cups | Gymnastics: Chalk | Yoga: Stretch
    Rock climbing: Grip | Horse racing: Bets | Sailing: Knots | Rowing: Backwards | Weightlifting: Grunt
    Darts: Pub | Pool: Cue | Chess: Think ahead | Poker: Bluff | Monopoly: Family fights
    Hide and seek: Giggles | Tug of war: Rope burn | Dodgeball: Flinch | Frisbee: Park | Trampoline: Gravity
    Paintball: Bruises | Mini golf: Windmill | Jump rope: Skip | Arm wrestling: Elbow | Trivia night: Team name
  `,
  Nature: `
    Sun: Staring | Moon: Phases | Star: Twinkle | Cloud: Shapes | Rain: Puddles
    Snow: Cancelled | Thunder: Delay | Lightning: Flash | Rainbow: After | Tornado: Siren drill
    Hurricane: Names | Earthquake: Cracks | Volcano: Dormant | Tsunami: Evacuate | Avalanche: Loud noises
    Fog: Headlights | Wind: Invisible | Ocean: Salty | River: Current | Lake: Cabin
    Waterfall: Roar | Mountain: Summit | Desert: Thirsty | Jungle: Vines | Forest: Lost trail
    Island: Stranded | Cave: Echo | Cliff: Edge | Glacier: Shrinking | Iceberg: Tip
    Sand: Everywhere | Mud: Boots | Rock: Solid | Diamond: Forever | Gold: Rush
    Tree: Rings | Leaf: Autumn | Flower: Bouquet | Rose: Thorns | Sunflower: Tall
    Cactus: Ouch | Grass: Mow | Mosquito: Itch | Spider: Corner | Ant: Picnic
    Fire: Gather | Shadow: Follows | Sunset: Photos | Coral reef: Bleached | Northern lights: Lucky
  `,
  Travel: `
    Airplane: Window seat | Helicopter: Hover | Train: Platform | Bus: Exact change | Taxi: Hail
    Bicycle: Training | Motorcycle: Leather | Scooter: Sidewalk | Skateboard: Kickflip | Truck: Highway
    Ambulance: Urgent | Fire truck: Ladder | Tractor: Countryside | Limousine: Prom | Race car: Pit stop
    Convertible: Hair | Camper van: Freedom | Submarine: Periscope | Cruise ship: Buffet | Canoe: Tippy
    Sailboat: Breeze | Ferry: Commute | Hot air balloon: Basket | Rocket: Launch | Parachute: Trust
    Passport: Bad photo | Suitcase: Overpacked | Backpack: Straps | Map: Folding | Compass: North
    Tent: Poles | Sleeping bag: Caterpillar | Sunscreen: Missed a spot | Postcard: Wish you were here | Souvenir: Overpriced
    Seat belt: Click | Traffic light: Three | Roundabout: Yield | Speed bump: Slow down | Parking ticket: Windshield
    Road trip: Snacks | Honeymoon: Newlyweds | Jet lag: Awake | Boarding pass: Scan | Security line: Belt off
    Hostel: Bunk | Tour guide: Flag | Flat tire: Stranded roadside | Elevator: Awkward | Escalator: Stand right
  `,
  Clothes: `
    T-shirt: Slogan | Jeans: Worn in | Shorts: Knees | Dress: Occasion | Skirt: Twirl
    Suit: Interview | Tie: Choking | Bow tie: Formal | Hoodie: Borrowed | Sweater: Grandma
    Raincoat: Yellow | Winter coat: Bulky | Leather jacket: Rebel | Vest: Sleeveless | Pajamas: Comfy
    Bathrobe: Spa | Underwear: Private | Socks: Pairs | Sneakers: Squeaky | High heels: Painful
    Sandals: Toes | Flip-flops: Slap | Boots: Stomp | Slippers: Shuffle | Hat: Tip it
    Baseball cap: Brim | Beanie: Ears | Cowboy hat: Saddle | Helmet: Protection | Crown: Inherited
    Scarf: Neck | Gloves: Fingers | Mittens: Thumb | Belt: Buckle | Suspenders: Snap
    Sunglasses: Celebrity | Glasses: Smudged | Contact lenses: Blink | Watch: Wrist | Necklace: Clasp
    Earrings: Pierced | Wedding ring: Promise | Bracelet: Charm | Purse: Bottomless | Wallet: Thin
    Zipper: Stuck | Button: Popped off | Swimsuit: Tan lines | Uniform: Identical | Costume: Disguise
  `,
  "Make-believe": `
    Dragon: Treasure | Unicorn: Sparkles | Mermaid: Tail | Vampire: Invite | Werewolf: Monthly
    Zombie: Shuffling | Ghost: Unfinished | Witch: Cackle | Wizard: Beard | Fairy: Wings
    Giant: Footsteps | Troll: Toll | Goblin: Greedy | Elf: Pointy | Dwarf: Mining
    Ogre: Swamp | Genie: Three chances | Pirate: Parrot friend | Knight: Armor | Princess: Tower
    King: Throne | Robot: Beeping | Alien: Visitor | Superhero: Cape | Villain: Monologue
    Sidekick: Second | Mummy: Unravel | Skeleton: Rattle | Monster: Under the bed | Demon: Summoned
    Angel: Halo | Santa Claus: List | Easter Bunny: Hunt | Tooth fairy: Pillow money | Leprechaun: Rainbow’s end
    Bigfoot: Blurry | Loch Ness monster: Tourists | Kraken: Tentacles | Phoenix: Rebirth | Cyclops: Depth perception
    Centaur: Half | Medusa: Eye contact | Time machine: Paradox | Magic wand: Flick | Crystal ball: Predict
    Flying carpet: Woven | Treasure map: X | Haunted doll: Blinked | Invisibility cloak: Sneaking | Potion: Brew
  `,
}

export type Category = keyof typeof lists
export type Entry = { word: string; hint: string; category: Category }

export const categories = Object.keys(lists).filter((key): key is Category => Object.hasOwn(lists, key))

export const entries: Entry[] = categories.flatMap(category => lists[category].trim().split(/\s*[|\n]\s*/).map(item => {
  const [word, hint] = item.split(": ")
  return { word, hint, category }
}))
