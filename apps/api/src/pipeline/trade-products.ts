/*
 * What shops, makers and service firms of common trades typically offer in India. The AI lists these by
 * itself when it writes a website; this list is the floor under it (offers.ts): when the copy still names
 * too few products after its one repair, the missing ones come from here, marked as suggested, so a
 * person confirms each. Every text says only what the thing is and what it is used for: no brand, price,
 * stock, quality or number, and nothing about the business (checked by tests/offers.test.ts).
 * One entry a line: "name | category | what it is. What it is used for."
 */

export interface TypicalOffer {
  title: string;
  category: string;
  description: string;
}
export interface Trade {
  key: string;
  /** Goods to sell, or kinds of work */
  kind: 'goods' | 'services';
  /** Words of the owner's own description that name the trade */
  words: RegExp;
  offers: TypicalOffer[];
}

const list = (text: string): TypicalOffer[] =>
  text
    .trim()
    .split('\n')
    .map((line) => {
      const [title, category, description] = line.split('|').map((c) => c.trim());
      return { title: title!, category: category!, description: description! };
    });
const goods = (key: string, words: RegExp, text: string): Trade => ({
  key,
  kind: 'goods',
  words,
  offers: list(text),
});
const services = (key: string, words: RegExp, text: string): Trade => ({
  key,
  kind: 'services',
  words,
  offers: list(text),
});

/** Narrower trades first: of two that fit equally well, the first one is taken. */
export const TRADES: Trade[] = [
  goods(
    'hardware',
    /\b(?:hardware|fasteners?|bolts?|screws?|hand ?tools?|sanitary|plumbing (?:materials?|goods)|building materials?|paints?|cement)\b/giu,
    `
Bolts | Fasteners | Threaded metal fasteners with a head at one end. Used with nuts to hold machine parts, frames and furniture together.
Nuts | Fasteners | Threaded metal pieces that tighten onto bolts. Used wherever a joint may need to be opened again.
Screws | Fasteners | Threaded fasteners that grip the material they are driven into. Used in wood, metal sheets and wall plugs.
Nails | Fasteners | Plain metal pins driven in with a hammer. Used in carpentry, packing cases and shuttering.
Washers | Fasteners | Flat metal rings placed under a bolt head or nut. They spread the load and protect the surface.
Hammers | Hand tools | Striking tools with a metal head and a handle. Used for driving nails, shaping metal and light breaking work.
Screwdrivers | Hand tools | Tools with a shaped tip for turning screws. Used in electrical work, furniture fitting and home repairs.
Pliers | Hand tools | Gripping tools with two handles. Used for holding, bending and cutting wire.
Measuring tapes | Hand tools | Flexible tapes that roll into a case. Used by carpenters, masons and tailors for measuring lengths.
Door locks | Door fittings | Locks fitted to doors, gates and shutters. Used in homes, shops and godowns.
Door hinges | Door fittings | Metal joints on which a door or shutter turns. Used in doors, cupboards and cabinets.
PVC pipes | Plumbing | Rigid plastic pipes for carrying water. Used in home plumbing, drainage and farms.
Water taps | Plumbing | Fittings that open and close the flow of water. Used in kitchens, bathrooms and gardens.
Paint brushes | Painting | Brushes for applying paint, primer and polish. Used on walls, doors, grills and furniture.`,
  ),
  goods(
    'dairy',
    /\b(?:dairy|milk|paneer|ghee|curd|dahi|buttermilk|butter|cheese)\b/giu,
    `
Milk | Milk | Fresh milk for drinking and cooking. Used for tea, curd, sweets and daily meals.
Curd | Curd and drinks | Milk set with a culture until thick. Eaten with meals and used in kadhi, raita and marinades.
Buttermilk | Curd and drinks | A light drink made by churning curd with water. Served with meals, plain or with cumin and salt.
Lassi | Curd and drinks | A thick drink of churned curd. Served sweet or salted with meals and snacks.
Paneer | Paneer and cheese | Soft fresh cheese pressed into blocks. Used in curries, grills and snacks.
Cheese | Paneer and cheese | Firm cheese made from milk. Used in sandwiches, pizza and baking.
Ghee | Ghee and butter | Clarified butter made by slow heating. Used for cooking, sweets and rotis.
Butter | Ghee and butter | Butter churned from cream. Used on bread and rotis, and in cooking and baking.
Fresh cream | Ghee and butter | The thick part of milk, separated from it. Used in gravies, desserts and cakes.
Shrikhand | Milk sweets | A sweet of strained curd, sugar and cardamom. Served with puri and at festive meals.
Basundi | Milk sweets | Milk thickened by slow boiling, with nuts and cardamom. Served chilled as a dessert.
Peda | Milk sweets | Small round sweets of thickened milk and sugar. Given as prasad and at family occasions.
Mawa | Milk sweets | Milk reduced until it is solid. Used for making pedas, barfis and gulab jamuns.`,
  ),
  goods(
    'sweets',
    /\b(?:sweets?|mithai|namkeens?|farsan|bakery|cakes?|biscuits?|snacks?)\b/giu,
    `
Peda | Milk sweets | Small round sweets of thickened milk and sugar. Given as prasad and at family occasions.
Kaju katli | Dry fruit sweets | Thin diamond pieces made from ground cashew and sugar. Served and gifted at festivals and weddings.
Besan ladoo | Ladoos | Round sweets of roasted gram flour, ghee and sugar. Eaten at festivals and kept at home as a snack.
Motichoor ladoo | Ladoos | Ladoos made from fine fried gram flour pearls in syrup. Served at weddings, poojas and celebrations.
Gulab jamun | Syrup sweets | Fried milk dumplings soaked in sugar syrup. Served warm as a dessert at meals and functions.
Jalebi | Syrup sweets | Crisp spirals of fried batter dipped in syrup. Eaten at breakfast with fafda and at festivals.
Barfi | Milk sweets | Flat pieces of thickened milk and sugar with nuts. Used for gifting and family functions.
Sev | Namkeen | Thin crisp noodles of gram flour. Eaten as a snack and sprinkled over chaat.
Ganthiya | Namkeen | Soft or crisp fried sticks of gram flour. Eaten at breakfast with chutney and fried chillies.
Chevdo | Namkeen | A mixture of flattened rice, nuts and spices. Served with tea and packed for travel.
Khakhra | Dry snacks | Thin roasted wheat discs. Eaten at breakfast or as a light snack.
Biscuits | Bakery | Baked dry biscuits, sweet or salted. Served with tea at home and in offices.`,
  ),
  goods(
    'grocery',
    /\b(?:groce\w*|kirana|provisions?|general store|supermarket|fmcg|food ?grains?|wholesale (?:food|grain)\w*|spices?|masalas?|sugar|pulses|rice|edible oils?)\b/giu,
    `
Rice | Grains and flour | Milled rice for daily meals. Used for plain rice, khichdi, pulao and idli batter.
Wheat flour | Grains and flour | Ground whole wheat. Used for rotis, puris and parathas.
Gram flour | Grains and flour | Flour ground from split chickpeas. Used for bhajiya, kadhi, sweets and farsan.
Toor dal | Pulses | Split pigeon peas. Cooked as daily dal and used in sambar.
Moong dal | Pulses | Split green gram. Used for khichdi, dal and light meals.
Chickpeas | Pulses | Whole dried chickpeas. Used for chole, salads and snacks.
Sugar | Staples | Refined crystal sugar. Used for tea, sweets and everyday cooking.
Salt | Staples | Table salt for cooking. Used in every kitchen and in pickles and farsan.
Cooking oil | Oils | Edible oil for frying and cooking. Used in homes, hotels and snack kitchens.
Tea | Beverages | Dried tea leaves for brewing. Used in homes, offices and tea stalls.
Turmeric powder | Spices | Ground dried turmeric. Used for colour and flavour in dals and curries.
Red chilli powder | Spices | Ground dried red chillies. Used to season curries, pickles and snacks.
Biscuits | Packed foods | Packed sweet and salted biscuits. Served with tea and kept for school tiffins.
Bath soap | Home care | Bars of soap for daily bathing. Used in homes, hostels and guest houses.
Washing powder | Home care | Detergent powder for clothes. Used for hand washing and in washing machines.`,
  ),
  goods(
    'machining',
    /\b(?:cnc|vmc|lathes?|machin\w+|milling|turned parts?|fabricat\w+|engineering works?|casting\w*|forging\w*|components?|precision parts?)\b/giu,
    `
Shafts | Turned parts | Round bars turned to a drawing. Used to carry rotation in pumps, motors and gearboxes.
Bushes | Turned parts | Short hollow sleeves turned to a close fit. Used as a wearing surface around pins and shafts.
Pins | Turned parts | Solid round parts with plain or grooved ends. Used for locating and joining machine parts.
Spacers | Turned parts | Plain rings and tubes cut to length. Used to keep a set distance between two parts.
Threaded studs | Turned parts | Round bars threaded at one or both ends. Used to fasten covers, flanges and machine beds.
Flanges | Flanges and rings | Flat rings with drilled holes. Used for joining pipes, valves and pump bodies.
Rings | Flanges and rings | Turned metal rings for seats and seals. Used in bearings, valves and couplings.
Pulleys | Drive parts | Grooved wheels that carry a belt. Used in pumps, compressors and farm machines.
Gears | Drive parts | Toothed wheels that pass motion from one shaft to another. Used in gearboxes and drives.
Couplings | Drive parts | Parts that join two shafts end to end. Used between motors and pumps.
Brackets | Milled parts | Milled or fabricated supports with drilled holes. Used for mounting motors, panels and guards.
Bearing housings | Milled parts | Machined blocks that hold a bearing in line. Used on conveyors, fans and shafts.
Valve bodies | Milled parts | Machined bodies with ports and threads. Used in water, oil and air lines.
Jigs and fixtures | Tooling | Holding devices made for one job. Used to keep parts in place during drilling, milling and welding.`,
  ),
  goods(
    'automotive',
    /\b(?:auto(?:mobile|motive)? (?:parts?|spares?|accessories)|spare parts?|car accessories|bike accessories|tyres?|lubricants?|(?:two|four)[- ]wheeler parts?)\b/giu,
    `
Brake pads | Brakes and clutch | Friction pads that press on the brake disc. Changed when they wear thin during normal driving.
Clutch plates | Brakes and clutch | Plates that connect the engine to the gearbox. Changed when the clutch begins to slip.
Oil filters | Filters and oils | Filters that keep dirt out of the engine oil. Changed along with the oil at each service.
Air filters | Filters and oils | Filters that clean the air going into the engine. Changed or cleaned during regular service.
Engine oil | Filters and oils | Oil that lubricates and cools the engine. Used in two-wheelers, cars and farm vehicles.
Spark plugs | Engine and electrical | Parts that light the fuel in petrol engines. Changed when starting becomes difficult.
Batteries | Engine and electrical | Batteries that start the engine and run the lights. Used in two-wheelers, cars and tractors.
Headlight bulbs | Engine and electrical | Bulbs for the front lamps of a vehicle. Changed when the light turns weak or stops.
Tyres | Tyres and chains | Rubber tyres for road and farm vehicles. Chosen by the size marked on the old tyre.
Chain sprocket sets | Tyres and chains | The chain and toothed wheels that drive a motorcycle. Changed together as a set when worn.
Seat covers | Accessories | Fitted covers for vehicle seats. Used to protect the seats and make cleaning easy.
Side mirrors | Accessories | Mirrors that show the road behind. Used on two-wheelers, cars and goods vehicles.
Helmets | Accessories | Protective headgear for riders. Worn by the rider and the pillion on two-wheelers.`,
  ),
  goods(
    'electrical',
    /\b(?:electricals?|electric (?:goods|shop|items|store)|wires?|switch(?:es)?|switchgear|led lights?|lighting|fans?)\b/giu,
    `
Electric wires | Wires and cables | Insulated copper wires for house wiring. Used for lights, fans and power points.
Cables | Wires and cables | Thicker insulated conductors for heavier loads. Used for motors, pumps and main lines.
Switches | Switches and protection | Wall switches for lights and fans. Used in homes, shops and offices.
Sockets | Switches and protection | Wall outlets for plugging in appliances. Used in kitchens, offices and workshops.
Circuit breakers | Switches and protection | Safety switches that cut the supply on overload. Used in distribution boards.
Distribution boards | Switches and protection | Boxes that divide the main supply into separate lines. Used in homes, shops and small factories.
LED bulbs | Lighting | Energy-saving bulbs for general lighting. Used in rooms, passages and outdoor fittings.
Tube lights | Lighting | Long light fittings for even light. Used in shops, offices and kitchens.
Ceiling fans | Fans | Fans fixed to the ceiling. Used in bedrooms, shops and classrooms.
Exhaust fans | Fans | Fans that push out stale air. Used in kitchens, bathrooms and workshops.
Extension boards | Accessories | Boards that carry power to more than one appliance. Used where the wall socket is far away.
Insulation tape | Accessories | Adhesive tape for covering wire joints. Used in wiring and small electrical repairs.
Door bells | Accessories | Bells that ring from a switch at the door. Used in homes, offices and clinics.`,
  ),
  goods(
    'electronics',
    /\b(?:computers?|laptops?|mobiles?|mobile phones?|smartphones?|electronics?|televisions?|tvs?|cctv|printers?|home appliances?)\b/giu,
    `
Laptops | Computers | Portable computers with a built-in screen and keyboard. Used for study, office work and travel.
Desktop computers | Computers | Computers with a separate cabinet, monitor and keyboard. Used in offices, schools and billing counters.
Monitors | Computers | Screens that connect to a computer. Used at work desks, for gaming and for camera viewing.
Printers | Printers and storage | Machines that print documents from a computer. Used in homes, shops and offices.
Pen drives | Printers and storage | Small storage devices that plug into a computer. Used for carrying and sharing files.
External hard drives | Printers and storage | Storage boxes for large files. Used for backups, photos and accounts data.
Smartphones | Phones | Mobile phones with a touch screen. Used for calls, messages, payments and photos.
Phone covers | Phones | Cases that fit around a phone. Used to protect it from scratches and drops.
Chargers | Accessories | Adapters and cables for charging devices. Used for phones, tablets and earphones.
Headphones | Accessories | Headsets for listening and calls. Used for music, classes and online meetings.
Keyboards | Accessories | Keyboards that connect to a computer. Used for typing at office and home desks.
Wi-Fi routers | Networking | Devices that share an internet line without wires. Used in homes, shops and offices.
CCTV cameras | Networking | Cameras for watching over a place. Used at shops, homes and factory gates.`,
  ),
  goods(
    'jewellery',
    /\b(?:jewell?er(?:y|s)?|gold|silver|diamonds?|ornaments?|imitation)\b/giu,
    `
Necklaces | Necklaces and pendants | Ornaments worn around the neck. Chosen for weddings, festivals and family functions.
Pendants | Necklaces and pendants | Small hanging ornaments worn on a chain. Worn daily or given as a gift.
Mangalsutras | Necklaces and pendants | Necklaces of black beads worn by married women. Chosen for weddings and daily wear.
Neck chains | Necklaces and pendants | Plain or patterned chains for the neck. Worn alone or with a pendant.
Rings | Rings | Ornaments for the finger, plain or set with stones. Chosen for engagements and daily wear.
Earrings | Earrings | Ornaments for the ears, from small tops to long drops. Worn daily and with festive clothes.
Jhumkas | Earrings | Bell-shaped hanging earrings. Worn with sarees, chaniya cholis and bridal clothes.
Nose pins | Earrings | Small ornaments for the nose. Worn daily and as part of a bridal set.
Bangles | Bangles and bracelets | Rigid rings for the wrist, worn singly or in sets. Chosen for weddings and festivals.
Bracelets | Bangles and bracelets | Flexible ornaments for the wrist. Worn daily and given as gifts.
Anklets | Bangles and bracelets | Chains worn around the ankle, often with small bells. Worn daily and at weddings.
Bridal sets | Bridal | Matching necklace, earrings and other pieces. Worn by the bride at wedding functions.`,
  ),
  goods(
    'furniture',
    /\b(?:furniture|sofas?|wardrobes?|beds?|mattress(?:es)?|modular kitchens?|wood ?work\w*|carpent\w+)\b/giu,
    `
Sofa sets | Living room | Cushioned seating for two or more people. Used in living rooms, offices and waiting areas.
Centre tables | Living room | Low tables placed before a sofa. Used for tea, books and decoration.
TV units | Living room | Low cabinets with room for a television and wires. Used in living rooms and bedrooms.
Beds | Bedroom | Frames that hold a mattress, with or without storage. Used in bedrooms and guest rooms.
Wardrobes | Bedroom | Tall cupboards with shelves and hanging space. Used for clothes, linen and valuables.
Mattresses | Bedroom | Padded bases for sleeping. Used on beds, diwans and floors.
Dressing tables | Bedroom | Tables with a mirror and drawers. Used for getting ready and keeping cosmetics.
Dining tables | Dining and study | Tables sized for family meals. Used in dining rooms and canteens.
Dining chairs | Dining and study | Straight-backed chairs for the table. Used in homes, hotels and halls.
Study tables | Dining and study | Desks with space for books and a computer. Used by students and for work at home.
Bookshelves | Storage | Open shelves for books and display. Used in homes, schools and offices.
Shoe racks | Storage | Narrow racks for footwear. Used near the entrance of homes and clinics.
Office chairs | Office | Chairs with wheels and an adjustable seat. Used at desks and computer tables.`,
  ),
  goods(
    'clothing',
    /\b(?:cloth(?:es|ing)?|garments?|textiles?|sarees?|apparel|dress(?:es)?|boutique|readymade|kurtis?|uniforms?|fabrics?|fashion)\b/giu,
    `
Sarees | Women's wear | Long draped garments in cotton, silk and blends. Worn daily, at work and at weddings.
Kurtis | Women's wear | Stitched tops worn with leggings or trousers. Used for college, office and daily wear.
Salwar suits | Women's wear | Sets of a tunic, salwar and dupatta. Worn daily and at family functions.
Chaniya cholis | Women's wear | Flared skirts with a blouse and dupatta. Worn at Navratri and weddings.
Leggings | Women's wear | Stretchable fitted bottoms. Worn under kurtis and tunics.
Shirts | Men's wear | Buttoned shirts in plain and patterned cloth. Worn at the office, at functions and daily.
T-shirts | Men's wear | Soft knitted tops. Worn at home, for sport and for travel.
Trousers | Men's wear | Stitched trousers for formal and casual use. Worn with shirts and T-shirts.
Jeans | Men's wear | Trousers of strong denim cloth. Worn for travel, college and daily use.
Kurta sets | Men's wear | A long shirt with matching bottoms. Worn at festivals, poojas and weddings.
Kids' frocks | Children's wear | One-piece dresses for girls. Worn at parties, festivals and daily.
School uniforms | Children's wear | Shirts, trousers and skirts in school colours. Worn by students through the school term.
Dress materials | Fabrics | Unstitched cloth sold as a set. Used for tailoring suits to measure.
Bed sheets | Home textiles | Printed and plain sheets for beds. Used in homes, hostels and hotels.`,
  ),
  goods(
    'agriculture',
    /\b(?:agri\w*|farm(?:ing|ers?)?|fertili[sz]ers?|pesticides?|seeds?|irrigation|krushi|agro)\b/giu,
    `
Vegetable seeds | Seeds | Seeds for crops such as tomato, okra and chilli. Sown in farms, kitchen gardens and nurseries.
Cotton seeds | Seeds | Seeds for the cotton crop. Sown at the start of the monsoon.
Groundnut seeds | Seeds | Selected kernels for sowing. Used for the monsoon and summer groundnut crop.
Wheat seeds | Seeds | Grain selected for sowing. Used for the winter wheat crop.
Fertilizers | Crop nutrition | Plant food that adds nutrients to the soil. Used at sowing and while the crop grows.
Organic manure | Crop nutrition | Decomposed natural matter for the soil. Used before sowing and around fruit trees.
Pesticides | Crop protection | Products that protect crops from insects. Used as directed on the label.
Herbicides | Crop protection | Products that control weeds. Used before or after the crop comes up, as directed.
Sprayers | Tools and irrigation | Pumps carried by hand or on the back. Used for spreading liquid on crops.
Drip irrigation pipes | Tools and irrigation | Pipes that give water drop by drop at the roots. Used for cotton, vegetables and orchards.
Water pumps | Tools and irrigation | Pumps that lift water from wells and tanks. Used for watering fields and filling tanks.
Shovels | Tools and irrigation | Digging tools with a broad blade. Used for channels, beds and moving soil.
Cattle feed | Animal care | Mixed feed for cows and buffaloes. Given along with dry and green fodder.`,
  ),
  goods(
    'restaurant',
    /\b(?:restaurants?|caf[eé]s?|dhabas?|tiffins?|catering|caterers?|canteens?|fast ?food|thali|eatery|food (?:stall|truck))\b/giu,
    `
Gujarati thali | Meals | A full plate of rotli, shaak, dal, rice and farsan. Served at lunch and dinner.
Punjabi thali | Meals | A plate of naan or roti with paneer, dal, rice and salad. Served at lunch and dinner.
Dal fry with rice | Meals | Yellow dal tempered with cumin and garlic, served with rice. Eaten as a light, filling meal.
Vegetable biryani | Meals | Rice cooked with vegetables and whole spices. Served with raita.
Paneer butter masala | Main dishes | Paneer in a mild tomato and butter gravy. Eaten with roti, naan or rice.
Mixed vegetable curry | Main dishes | Seasonal vegetables cooked in a spiced gravy. Eaten with roti or rice.
Masala dosa | Snacks | A crisp rice pancake with potato filling. Served with sambar and chutney.
Pav bhaji | Snacks | Mashed spiced vegetables with buttered buns. Eaten as an evening snack or light dinner.
Samosa | Snacks | Fried pastry with a spiced potato filling. Served with chutney and tea.
Vegetable sandwich | Snacks | Bread layered with vegetables and chutney. Served plain or grilled.
Masala chai | Drinks | Tea boiled with milk, ginger and spices. Served through the day.
Buttermilk | Drinks | A light drink of churned curd and water. Served with meals.`,
  ),
  services(
    'dental',
    /\b(?:dent(?:al|ist\w*)|teeth|orthodont\w*)\b/giu,
    `
Dental check-ups | General care | A dentist looks at the teeth and gums and explains what was seen. It suits anyone who wants to know the state of their teeth. The patient can ask questions before deciding on any treatment.
Teeth cleaning | General care | Cleaning removes plaque and tartar from the teeth and along the gums. It suits patients with stains or bleeding gums. The dentist also explains how to brush and care for the teeth at home.
Tooth fillings | Treatment | A filling closes a cavity after the decayed part is removed. It suits teeth with early or moderate decay. The patient can then chew on that tooth again.
Root canal treatment | Treatment | This treatment cleans the inside of an infected tooth and seals it. It is considered when the nerve of the tooth is affected. The dentist explains each visit before the work begins.
Crowns and bridges | Treatment | Crowns cover a weak tooth and bridges fill the gap of a missing one. They suit patients who find chewing difficult. Measurements are taken so that the piece matches the bite.
Dentures | Treatment | Dentures replace several missing teeth and can be taken out for cleaning. They suit older patients and anyone who has lost many teeth. The fit is adjusted over a few visits.
Braces | Alignment | Braces move crowded or uneven teeth into line step by step. They suit children, teenagers and adults. Regular visits are needed to adjust them.
Children's dental care | General care | Children are seen for check-ups, cavities and brushing advice. Parents can stay and ask questions. The visit is kept calm and simple for the child.`,
  ),
  services(
    'clinic',
    /\b(?:clinics?|hospitals?|doctors?|physicians?|paediatric\w*|pediatric\w*|physiotherap\w*|ayurved\w*|homoeopath\w*|homeopath\w*|gynaec\w*|dermatolog\w*|orthopaedic\w*)\b/giu,
    `
General consultation | Consultation | The doctor listens to the complaint, examines the patient and explains the next step. It suits adults and children with everyday health problems. Patients can bring old prescriptions and reports along.
Fever and infection care | Consultation | Patients with fever, cough, cold or stomach infection are examined and advised. The doctor may suggest tests when they are needed. The patient is told what to watch for at home.
Blood pressure check-ups | Long-term care | Blood pressure is measured and noted at each visit. It suits patients who already take medicine and those who want to know their reading. The doctor discusses food, rest and medicine.
Diabetes care | Long-term care | Patients with diabetes are seen regularly and their reports are reviewed. Food, activity and medicine are discussed in simple words. Family members can join the conversation.
Children's health visits | Family care | Children are seen for common illnesses, growth and feeding questions. Parents can describe what they noticed at home. The doctor explains the care in plain language.
Care for older patients | Family care | Older patients are seen for joint pain, weakness and long-running conditions. A family member can come along to the visit. The medicines already in use are reviewed together.
Wound dressing | Procedures | Small cuts, burns and healing wounds are cleaned and dressed. It suits patients who need their dressing changed regularly. The patient is told how to keep the wound dry and clean.
Health check-ups | Family care | A general check-up looks at weight, blood pressure and basic reports. It suits people who feel well but want to know their health. The doctor then explains what the findings mean.`,
  ),
  services(
    'garage',
    /\b(?:garages?|(?:car|bike|vehicle|auto|two[- ]wheeler) (?:service|servicing|repair\w*|workshop)|mechanics?)\b/giu,
    `
General servicing | Regular care | Oil, filters, brakes and fluids are checked and changed as needed. It suits vehicles that are used every day. The owner is told what was found before extra work begins.
Brake repair | Repairs | Pads, shoes, discs and cables are checked and replaced when worn. It suits vehicles that squeal or take longer to stop. The brakes are tested before the vehicle is handed over.
Clutch repair | Repairs | The clutch is opened, checked and repaired or replaced. It suits vehicles where the clutch slips or feels hard. The gear change is tested afterwards.
Engine repair | Repairs | Noise, smoke, heating and starting problems are traced to their cause. The mechanic explains the fault first. Parts are opened only after the owner agrees.
Battery and electrical work | Repairs | Lights, horn, starter, wiring and battery are tested. It suits vehicles that do not start or lose charge. Faulty parts are repaired or replaced.
Tyre and wheel work | Regular care | Tyres are checked, changed and balanced. It suits vehicles that pull to one side or wear tyres unevenly. The air pressure is set as well.
Denting and painting | Body work | Dents and scratches are filled, levelled and painted. It suits vehicles after a small accident or long use. The shade is matched to the rest of the body.
Washing and cleaning | Regular care | The body, wheels and cabin are washed and cleaned. It suits vehicles after a journey or the monsoon. Seats and mats can be cleaned in the same visit.`,
  ),
  services(
    'repair',
    /\b(?:repair\w*|servicing|maintenance|amc|installation)\b/giu,
    `
Fault finding | Repairs | The appliance or device is checked to find what has gone wrong. It suits customers who do not know the cause of the problem. The fault is explained before any part is opened.
Part replacement | Repairs | A worn or broken part is taken out and a suitable one is fitted. It suits devices that are otherwise in working order. The old part can be shown to the customer.
Regular servicing | Regular care | The device is cleaned, checked and adjusted. It suits appliances that are used every day. Small problems can be noticed before they grow.
Installation | Installation | A new appliance or device is set up and connected. The customer is shown how to use it. The place and the wiring are checked first.
Cleaning | Regular care | Dust and deposits are removed from inside and outside. It suits devices that run hot or make noise. The device is tested after cleaning.
Electrical repairs | Repairs | Wiring, switches, plugs and power faults are checked and repaired. It suits devices that stop suddenly or do not start. The supply is tested as well.
Visits at home or office | Visits | Larger appliances can be looked at where they are used. The customer describes the problem when calling. The visit is arranged for a suitable time.
Advice on repair or replacement | Visits | Some devices are worth repairing and others are not. The condition is explained in plain words. The customer then decides what to do.`,
  ),
  services(
    'transport',
    /\b(?:transport\w*|logistics?|freight|truck(?:s|ing)?|cargo|couriers?|packers|movers|tempo|travels?|taxi|cabs?)\b/giu,
    `
Full truck loads | Goods transport | One vehicle carries the goods of one customer from loading to unloading. It suits factories and traders with larger loads. The route and the vehicle size are agreed before loading.
Part loads | Goods transport | Goods of several customers share one vehicle. It suits smaller consignments that do not fill a truck. Each lot is marked and kept apart.
Local delivery | Goods transport | Goods are moved within the city and to nearby places. It suits shops, godowns and small factories. Pick-up and drop points are fixed when booking.
Intercity transport | Goods transport | Goods travel between cities by road. It suits regular supplies between a factory and its dealers. The customer is told when the vehicle leaves.
Loading and unloading | Handling | Workers load, stack and unload the goods. It suits customers without people at one end. Heavy and fragile items are handled separately.
House shifting | Shifting | Furniture, utensils and boxes are moved to the new home. It suits families moving within the city or beyond. A list of the goods is made before loading.
Office shifting | Shifting | Desks, computers and files are moved to the new place. The move can be planned around working hours. Boxes are labelled by room or department.
Goods packing | Handling | Goods are wrapped and boxed before they travel. It suits glass, furniture and machine parts. The packing depends on the goods and the distance.`,
  ),
  services(
    'salon',
    /\b(?:salons?|beauty|parlou?rs?|spas?|make-?up|bridal make-?up|hair ?(?:cuts?|styling)|mehndi)\b/giu,
    `
Haircuts | Hair | Hair is cut and shaped to the length and style the client chooses. It suits all ages and hair types. The style is discussed before the cut begins.
Hair styling | Hair | Hair is set, curled, straightened or tied for an occasion. It suits weddings, parties and photo sessions. Clients can bring a picture of the style they like.
Hair colouring | Hair | Colour is applied to the roots or the full length. It suits clients who want a new shade or grey coverage. The shade is chosen together first.
Hair spa | Hair | A cream massage and steam treatment for dry hair. It suits hair that feels rough or tangled. The hair is washed and dried afterwards.
Facials | Skin | The face is cleansed, massaged and covered with a mask. It suits clients before a function or as regular care. The kind of facial depends on the skin.
Threading and waxing | Skin | Unwanted hair is removed from the face, arms and legs. It suits regular grooming between other visits. The skin is cleaned before and after.
Bridal make-up | Make-up | Make-up, hair and draping for the bride. It suits the wedding day and the functions around it. The look is discussed before the day.
Party make-up | Make-up | Make-up for functions, festivals and photographs. It suits guests and family members. The look can be light or full.`,
  ),
  services(
    'coaching',
    /\b(?:coaching|tuitions?|classes|academy|training institute|tutors?|school|education\w*)\b/giu,
    `
School subject classes | School | Students are taught the subjects of their school syllabus step by step. It suits children who need more time than the class allows. Doubts can be asked during the lesson.
Board exam preparation | School | The syllabus is revised chapter by chapter before the board exams. It suits students in their final classes at school. Practice papers are solved and discussed.
Maths classes | Subjects | Concepts are explained with solved examples and practice. It suits students who find the subject difficult. Each topic is practised before moving on.
Science classes | Subjects | Physics, chemistry and biology are taught with examples from daily life. It suits students preparing for school tests. Diagrams and definitions are revised regularly.
English classes | Subjects | Reading, writing, grammar and speaking are practised together. It suits school students and adults. Learners speak in every class.
Entrance exam preparation | Exams | Students practise the pattern and timing of entrance tests. It suits those who plan for college admission. Weak topics are found and repeated.
Doubt-solving sessions | Support | Students bring the questions they could not solve. The teacher works through them one at a time. It suits students who study by themselves.
Practice tests | Exams | Written tests show which chapters need more work. The answers are discussed afterwards. Parents can ask how the student is doing.`,
  ),
];

export const tradeByKey = (key: string): Trade | undefined => TRADES.find((t) => t.key === key);
