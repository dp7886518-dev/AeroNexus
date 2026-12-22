import type { DatabaseSync } from 'node:sqlite';

// Compact seed for all 125 additional India & international airports (128 total across 49 countries).
// Operational layers (gates, flights, crew, disruptions) are generated deterministically per hub
// so fresh cloud/serverless databases match the full global network without large static files.

type GlobalAirportTuple = [
  iata: string,
  icao: string,
  name: string,
  city: string,
  state: string,
  country: string,
  timezone: string,
  latitude: number,
  longitude: number,
  terminalsCount: number,
  runwaysCount: number,
  runwayStatus: string,
  weatherMode: string,
  slotCapacityPerHour: number,
  operationalNotes: string,
];

const GLOBAL_AIRPORTS: GlobalAirportTuple[] = [["ADD","HAAB","Addis Ababa Bole International Airport","Addis Ababa","Addis Ababa","Ethiopia","Africa/Addis_Ababa",8.9779,38.7993,2,2,"OPERATIONAL","VFR",46,"Primary East African hub with direct India and China widebody links."],["AJL","VELP","Lengpui Airport","Aizawl","Mizoram","India","Asia/Kolkata",23.8406,92.6197,1,1,"OPERATIONAL","MVFR",6,"Hill-terrain runway requiring strict visual/IFR approach minima."],["AMD","VAAH","Sardar Vallabhbhai Patel International Airport","Ahmedabad","Gujarat","India","Asia/Kolkata",23.0772,72.6347,2,1,"OPERATIONAL","VFR",30,"Western India hub with strong Gulf and domestic trunk connectivity."],["AMS","EHAM","Amsterdam Airport Schiphol","Amsterdam","North Holland","Netherlands","Europe/Amsterdam",52.3105,4.7683,1,6,"OPERATIONAL","MVFR",88,"Single-terminal concept with six wind-optimized runways."],["ARN","ESSA","Stockholm Arlanda Airport","Stockholm","Stockholm","Sweden","Europe/Stockholm",59.6519,17.9186,4,3,"OPERATIONAL","VFR",52,"Sweden largest gateway with winter de-icing pad readiness."],["ATH","LGAV","Athens International Airport","Athens","Attica","Greece","Europe/Athens",37.9364,23.9445,1,2,"OPERATIONAL","VFR",50,"Southeastern Europe hub serving Mediterranean and Middle East corridors."],["ATL","KATL","Hartsfield-Jackson Atlanta International Airport","Atlanta","Georgia","United States","America/New_York",33.6407,-84.4277,2,5,"OPERATIONAL","VFR",120,"Five parallel runways supporting world highest movement volume."],["ATQ","VIAR","Sri Guru Ram Dass Jee International Airport","Amritsar","Punjab","India","Asia/Kolkata",31.7096,74.7973,1,1,"OPERATIONAL","VFR",18,"Key international hub linking Punjab with Europe, Gulf, and Southeast Asia."],["AUH","OMAA","Zayed International Airport","Abu Dhabi","Abu Dhabi","United Arab Emirates","Asia/Dubai",24.433,54.6511,1,2,"OPERATIONAL","VFR",56,"Terminal A widebody hub with dual independent runways."],["BAH","OBBI","Bahrain International Airport","Manama","Muharraq","Bahrain","Asia/Bahrain",26.2708,50.6336,1,2,"OPERATIONAL","VFR",28,"Northern Gulf transit airfield serving regional and European routes."],["BBI","VEBS","Biju Patnaik International Airport","Bhubaneswar","Odisha","India","Asia/Kolkata",20.2444,85.8178,2,1,"OPERATIONAL","VFR",18,"East coast hub serving domestic trunk routes and Southeast Asia."],["BCN","LEBL","Josep Tarradellas Barcelona-El Prat","Barcelona","Catalonia","Spain","Europe/Madrid",41.2974,2.0833,2,3,"OPERATIONAL","VFR",68,"Mediterranean hub with coastal runway departure noise rules."],["BDQ","VABO","Vadodara Airport","Vadodara","Gujarat","India","Asia/Kolkata",22.3362,73.2263,1,1,"OPERATIONAL","VFR",12,"Industrial Gujarat domestic hub with modern green terminal."],["BHO","VABP","Raja Bhoj Airport","Bhopal","Madhya Pradesh","India","Asia/Kolkata",23.2875,77.3374,1,1,"OPERATIONAL","VFR",12,"Central hub connecting Madhya Pradesh capital to major metros."],["BKK","VTBS","Suvarnabhumi Airport","Bangkok","Samut Prakan","Thailand","Asia/Bangkok",13.6811,100.7473,1,3,"OPERATIONAL","VFR",74,"Main Indochina widebody hub serving global long-haul carriers."],["BLR","VOBL","Kempegowda International Airport","Bengaluru","Karnataka","India","Asia/Kolkata",13.1986,77.7066,2,2,"OPERATIONAL","VFR",60,"Independent parallel runways 09L/27R and 09R/27L supporting domestic and long-haul banks."],["BOG","SKBO","El Dorado International Airport","Bogotá","Cundinamarca","Colombia","America/Bogota",4.7016,-74.1469,2,2,"OPERATIONAL","MVFR",58,"High-altitude Andean hub bridging North and South America."],["BOS","KBOS","Boston Logan International Airport","Boston","Massachusetts","United States","America/New_York",42.3656,-71.0096,4,6,"OPERATIONAL","VFR",76,"New England coastal hub with strong transatlantic schedules."],["BRU","EBBR","Brussels Airport","Brussels","Flemish Brabant","Belgium","Europe/Brussels",50.901,4.4844,1,3,"OPERATIONAL","VFR",58,"European hub with strong African, North American, and cargo networks."],["CAI","HECA","Cairo International Airport","Cairo","Cairo","Egypt","Africa/Cairo",30.1219,31.4056,3,3,"OPERATIONAL","VFR",54,"North African crossroads serving Africa, Middle East, and Europe."],["CAN","ZGGG","Guangzhou Baiyun International Airport","Guangzhou","Guangdong","China","Asia/Shanghai",23.3924,113.2988,2,3,"OPERATIONAL","VFR",78,"Pearl River Delta major hub serving Asia-Pacific and global routes."],["CCJ","VOCL","Calicut International Airport","Kozhikode","Kerala","India","Asia/Kolkata",11.1368,75.9553,2,1,"OPERATIONAL","VFR",16,"Malabar region international gateway with frequent Middle East operations."],["CCU","VECC","Netaji Subhas Chandra Bose International Airport","Kolkata","West Bengal","India","Asia/Kolkata",22.6547,88.4467,1,2,"OPERATIONAL","MVFR",38,"Eastern India primary gateway connecting Northeast domestic sectors and Asia-Pacific."],["CDG","LFPG","Paris Charles de Gaulle Airport","Paris","Île-de-France","France","Europe/Paris",49.0097,2.5479,3,4,"OPERATIONAL","VFR",86,"Four-runway European hub with direct India and transatlantic links."],["CGK","WIII","Soekarno-Hatta International Airport","Jakarta","Banten","Indonesia","Asia/Jakarta",-6.1256,106.6559,3,3,"OPERATIONAL","VFR",70,"Indonesian flagship hub supporting widebody and domestic networks."],["CJB","VOCB","Coimbatore International Airport","Coimbatore","Tamil Nadu","India","Asia/Kolkata",11.029,77.0434,1,1,"OPERATIONAL","VFR",16,"Western Tamil Nadu hub serving domestic trunk routes and Singapore/Sharjah."],["CMB","VCBI","Bandaranaike International Airport","Colombo","Western","Sri Lanka","Asia/Colombo",7.1808,79.8841,1,1,"OPERATIONAL","VFR",24,"Indian Ocean transit node with heavy southern India traffic."],["CMN","GMMN","Mohammed V International Airport","Casablanca","Casablanca-Settat","Morocco","Africa/Casablanca",33.3675,-7.5898,2,2,"OPERATIONAL","VFR",38,"Atlantic Africa hub linking West Africa, Europe, and Americas."],["CNN","VOKN","Kannur International Airport","Kannur","Kerala","India","Asia/Kolkata",11.9186,75.5472,1,1,"OPERATIONAL","VFR",14,"Greenfield Kerala international hub serving Gulf and domestic corridors."],["COK","VOCI","Cochin International Airport","Kochi","Kerala","India","Asia/Kolkata",10.152,76.4019,3,1,"OPERATIONAL","VFR",28,"Solar-powered international gateway handling dense Middle East and domestic traffic."],["CPH","EKCH","Copenhagen Airport","Copenhagen","Capital","Denmark","Europe/Copenhagen",55.618,12.6508,3,3,"OPERATIONAL","VFR",64,"Nordic primary hub connecting Scandinavia with Asia and North America."],["CPT","FACT","Cape Town International Airport","Cape Town","Western Cape","South Africa","Africa/Johannesburg",-33.9715,18.6021,1,2,"OPERATIONAL","VFR",32,"Coastal hub serving southern Africa, Europe, and Middle East routes."],["DAC","VGHS","Hazrat Shahjalal International Airport","Dhaka","Dhaka","Bangladesh","Asia/Dhaka",23.8433,90.3978,3,1,"OPERATIONAL","MVFR",28,"Primary Bangladesh hub serving South Asia and Middle East corridors."],["DED","VIDN","Jolly Grant Airport","Dehradun","Uttarakhand","India","Asia/Kolkata",30.1897,78.1803,1,1,"OPERATIONAL","VFR",12,"Foothills gateway serving Uttarakhand and Himalayan helicopter transfers."],["DEL","VIDP","Indira Gandhi International Airport","New Delhi","Delhi NCR","India","Asia/Kolkata",28.5562,77.1,3,4,"OPERATIONAL","MVFR",76,"Four-runway CAT-IIIB operations active. Northern corridor traffic wave elevated."],["DFW","KDFW","Dallas/Fort Worth International Airport","Dallas","Texas","United States","America/Chicago",32.8998,-97.0403,5,7,"OPERATIONAL","VFR",112,"Seven-runway Texas hub linking Americas, Europe, and Asia."],["DIB","VEMN","Dibrugarh Airport","Dibrugarh","Assam","India","Asia/Kolkata",27.4839,95.0169,1,1,"OPERATIONAL","VFR",10,"Upper Assam gateway connecting eastern Arunachal and metros."],["DMU","VEMR","Dimapur Airport","Dimapur","Nagaland","India","Asia/Kolkata",25.8839,93.7711,1,1,"OPERATIONAL","VFR",8,"Nagaland primary commercial airfield serving Northeast sectors."],["DOH","OTHH","Hamad International Airport","Doha","Doha","Qatar","Asia/Qatar",25.2731,51.6081,1,2,"OPERATIONAL","VFR",64,"Global transit hub with rapid night-bank widebody connections."],["DUB","EIDW","Dublin Airport","Dublin","Leinster","Ireland","Europe/Dublin",53.4213,-6.2701,2,2,"OPERATIONAL","MVFR",56,"Transatlantic gateway featuring US CBP preclearance facilities."],["DXB","OMDB","Dubai International Airport","Dubai","Dubai","United Arab Emirates","Asia/Dubai",25.2532,55.3657,3,2,"OPERATIONAL","VFR",88,"Major global super-connector linking South Asia, Europe, Africa, and Americas."],["EWR","KEWR","Newark Liberty International Airport","Newark","New Jersey","United States","America/New_York",40.6895,-74.1745,3,3,"OPERATIONAL","MVFR",76,"New York metro transatlantic and India non-stop widebody hub."],["EZE","SAEZ","Ministro Pistarini International Airport","Buenos Aires","Buenos Aires","Argentina","America/Argentina/Buenos_Aires",-34.8222,-58.5358,1,2,"OPERATIONAL","VFR",34,"Southern Cone widebody gateway linking Europe and North America."],["FCO","LIRF","Leonardo da Vinci–Fiumicino Airport","Rome","Lazio","Italy","Europe/Rome",41.8003,12.2389,2,4,"OPERATIONAL","VFR",76,"Italy main intercontinental gateway linking Europe, India, and Americas."],["FRA","EDDF","Frankfurt Airport","Frankfurt","Hesse","Germany","Europe/Berlin",50.0379,8.5622,2,4,"OPERATIONAL","VFR",94,"Major Star Alliance hub with heavy India-Europe widebody traffic."],["GAU","VEGT","Lokpriya Gopinath Bordoloi International Airport","Guwahati","Assam","India","Asia/Kolkata",26.1061,91.5859,1,1,"OPERATIONAL","MVFR",20,"Gateway airport connecting all seven Northeast Indian states."],["GOI","VOGO","Goa Dabolim International Airport","Vasco da Gama","Goa","India","Asia/Kolkata",15.3808,73.8314,1,1,"OPERATIONAL","VFR",20,"South Goa coastal civil enclave with seasonal charter banks."],["GOX","VOGA","Manohar International Airport","Mopa","Goa","India","Asia/Kolkata",15.731,73.867,1,1,"OPERATIONAL","VFR",24,"North Goa greenfield international airport supporting widebody operations."],["GRU","SBGR","São Paulo/Guarulhos International Airport","São Paulo","São Paulo","Brazil","America/Sao_Paulo",-23.4356,-46.4731,3,2,"OPERATIONAL","VFR",60,"South America busiest international hub serving Europe, Americas, and Gulf."],["GWL","VIGR","Rajmata Vijaya Raje Scindia Airport","Gwalior","Madhya Pradesh","India","Asia/Kolkata",26.2933,78.2278,1,1,"OPERATIONAL","VFR",10,"New terminal operational linking northern Madhya Pradesh."],["HBX","VOHB","Hubballi Airport","Hubballi","Karnataka","India","Asia/Kolkata",15.3617,75.0849,1,1,"OPERATIONAL","VFR",10,"North Karnataka regional airport serving Bengaluru, Mumbai, and Hyderabad."],["HKG","VHHH","Hong Kong International Airport","Hong Kong","Lantau","Hong Kong","Asia/Hong_Kong",22.308,113.9185,2,3,"OPERATIONAL","VFR",76,"Three-runway East Asia cargo and passenger gateway."],["HKT","VTSP","Phuket International Airport","Phuket","Phuket","Thailand","Asia/Bangkok",8.1132,98.3169,2,1,"OPERATIONAL","VFR",24,"Leisure gateway linked directly with Indian and East Asian hubs."],["HND","RJTT","Tokyo Haneda Airport","Tokyo","Tokyo","Japan","Asia/Tokyo",35.5494,139.7798,3,4,"OPERATIONAL","VFR",90,"Central Tokyo hub balancing high-frequency domestic and international slots."],["IAD","KIAD","Washington Dulles International Airport","Dulles","Virginia","United States","America/New_York",38.9531,-77.4565,1,4,"OPERATIONAL","VFR",76,"US capital region intercontinental gateway with four runways."],["ICN","RKSI","Incheon International Airport","Seoul","Incheon","South Korea","Asia/Seoul",37.4602,126.4407,2,4,"OPERATIONAL","VFR",78,"Trans-Pacific and Northeast Asia premier transfer hub."],["IDR","VAID","Devi Ahilya Bai Holkar Airport","Indore","Madhya Pradesh","India","Asia/Kolkata",22.7218,75.8011,1,1,"OPERATIONAL","VFR",18,"Central India commercial hub with direct domestic and Sharjah services."],["IMF","VEIM","Bir Tikendrajit International Airport","Imphal","Manipur","India","Asia/Kolkata",24.76,93.8967,1,1,"OPERATIONAL","VFR",10,"Easternmost international airport serving Manipur and regional hubs."],["IST","LTFM","Istanbul Airport","Istanbul","Istanbul","Turkey","Europe/Istanbul",41.2753,28.7519,1,5,"OPERATIONAL","VFR",96,"Mega-hub bridging Europe, Asia, Middle East, and Africa."],["IXA","VEAT","Maharaja Bir Bikram Airport","Agartala","Tripura","India","Asia/Kolkata",23.887,91.2404,1,1,"OPERATIONAL","VFR",12,"Tripura capital hub linked heavily with Kolkata and Guwahati."],["IXB","VEBD","Bagdogra International Airport","Siliguri","West Bengal","India","Asia/Kolkata",26.6812,88.3286,1,1,"OPERATIONAL","VFR",14,"Strategic gateway serving Darjeeling, Sikkim, and North Bengal."],["IXC","VICG","Shaheed Bhagat Singh International Airport","Chandigarh","Chandigarh","India","Asia/Kolkata",30.6735,76.7885,1,1,"OPERATIONAL","VFR",18,"Serving Punjab, Haryana, and Chandigarh with Gulf and domestic connectivity."],["IXE","VOML","Mangaluru International Airport","Mangaluru","Karnataka","India","Asia/Kolkata",12.9613,74.8901,1,1,"OPERATIONAL","VFR",14,"Tabletop runway airfield with precision approach monitoring."],["IXJ","VIJU","Jammu Airport","Jammu","Jammu and Kashmir","India","Asia/Kolkata",32.6891,74.8374,1,1,"OPERATIONAL","VFR",12,"Joint-use civil enclave serving Jammu and Vaishno Devi sectors."],["IXL","VILH","Kushok Bakula Rimpochee Airport","Leh","Ladakh","India","Asia/Kolkata",34.1359,77.5465,1,1,"OPERATIONAL","MVFR",8,"High-altitude airfield (10,682 ft MSL); morning arrival slots prioritized for winds."],["IXM","VOMD","Madurai Airport","Madurai","Tamil Nadu","India","Asia/Kolkata",9.8345,78.0934,1,1,"OPERATIONAL","VFR",12,"Southern Tamil Nadu hub with Colombo and Middle East links."],["IXR","VERC","Birsa Munda Airport","Ranchi","Jharkhand","India","Asia/Kolkata",23.3143,85.3217,1,1,"OPERATIONAL","VFR",14,"Eastern plateau hub linking Jharkhand to Indian metros."],["IXS","VEKU","Silchar Airport","Silchar","Assam","India","Asia/Kolkata",24.9129,92.9787,1,1,"OPERATIONAL","VFR",8,"Barak Valley hub linking southern Assam with Kolkata and Guwahati."],["IXZ","VOPB","Veer Savarkar International Airport","Port Blair","Andaman and Nicobar","India","Asia/Kolkata",11.6412,92.7297,1,1,"OPERATIONAL","VFR",10,"Bay of Bengal island gateway serving mainland India trunk links."],["JAI","VIJP","Jaipur International Airport","Jaipur","Rajasthan","India","Asia/Kolkata",26.8242,75.8122,2,1,"OPERATIONAL","VFR",22,"CAT-IIIB alternate for Delhi NCR diversions during winter fog."],["JDH","VIJO","Jodhpur Airport","Jodhpur","Rajasthan","India","Asia/Kolkata",26.2511,73.0489,1,1,"OPERATIONAL","VFR",10,"Civil enclave serving western Rajasthan domestic routes."],["JED","OEJN","King Abdulaziz International Airport","Jeddah","Makkah","Saudi Arabia","Asia/Riyadh",21.6796,39.1565,3,3,"OPERATIONAL","VFR",58,"Red Sea gateway handling high seasonal pilgrimage traffic."],["JFK","KJFK","John F. Kennedy International Airport","New York","New York","United States","America/New_York",40.6413,-73.7781,5,4,"OPERATIONAL","VFR",84,"Major North American intercontinental hub with direct BOM/DEL/HYD links."],["JNB","FAOR","O. R. Tambo International Airport","Johannesburg","Gauteng","South Africa","Africa/Johannesburg",-26.1392,28.246,2,2,"OPERATIONAL","VFR",52,"High-altitude southern Africa primary long-haul hub."],["KIX","RJBB","Kansai International Airport","Osaka","Osaka","Japan","Asia/Tokyo",34.4347,135.244,2,2,"OPERATIONAL","VFR",48,"Offshore dual-runway hub serving western Japan."],["KTM","VNKT","Tribhuvan International Airport","Kathmandu","Bagmati","Nepal","Asia/Kathmandu",27.6966,85.3591,2,1,"OPERATIONAL","MVFR",18,"Mountain valley airport with RNP-AR approach procedures."],["KUL","WMKK","Kuala Lumpur International Airport","Kuala Lumpur","Selangor","Malaysia","Asia/Kuala_Lumpur",2.7456,101.7099,2,3,"OPERATIONAL","VFR",68,"Triple-runway Malaysian gateway with strong South Asia connectivity."],["KWI","OKKK","Kuwait International Airport","Kuwait City","Farwaniya","Kuwait","Asia/Kuwait",29.2266,47.9689,5,2,"OPERATIONAL","VFR",34,"Major Middle East hub connecting South Asia and Europe."],["LAX","KLAX","Los Angeles International Airport","Los Angeles","California","United States","America/Los_Angeles",33.9416,-118.4085,9,4,"OPERATIONAL","VFR",96,"US West Coast primary Pacific and domestic connector."],["LGW","EGKK","London Gatwick Airport","London","West Sussex","United Kingdom","Europe/London",51.1537,-0.1821,2,1,"OPERATIONAL","VFR",55,"World busiest single-runway airport during peak European waves."],["LHR","EGLL","London Heathrow Airport","London","Greater London","United Kingdom","Europe/London",51.47,-0.4543,4,2,"OPERATIONAL","MVFR",88,"High-density dual-runway hub with strict slot and noise alternation."],["LIM","SPJC","Jorge Chávez International Airport","Lima","Callao","Peru","America/Lima",-12.0219,-77.1143,1,2,"OPERATIONAL","VFR",44,"Pacific coast hub serving South America trunk connections."],["LIS","LPPT","Humberto Delgado Airport","Lisbon","Lisbon","Portugal","Europe/Lisbon",38.7742,-9.1342,2,1,"OPERATIONAL","VFR",42,"Atlantic gateway bridging Europe, Brazil, and North America."],["LKO","VILK","Chaudhary Charan Singh International Airport","Lucknow","Uttar Pradesh","India","Asia/Kolkata",26.7606,80.8893,3,1,"OPERATIONAL","MVFR",24,"Northern India hub with integrated Terminal 3 international wing."],["MAA","VOMM","Chennai International Airport","Chennai","Tamil Nadu","India","Asia/Kolkata",12.9941,80.1709,3,2,"OPERATIONAL","VFR",44,"Coastal hub serving South Asia, Gulf, and Southeast Asia corridors."],["MAD","LEMD","Adolfo Suárez Madrid-Barajas Airport","Madrid","Madrid","Spain","Europe/Madrid",40.4983,-3.5676,4,4,"OPERATIONAL","VFR",84,"Primary Europe-Latin America gateway with four independent runways."],["MCT","OOMS","Muscat International Airport","Muscat","Muscat","Oman","Asia/Muscat",23.5933,58.2844,1,2,"OPERATIONAL","VFR",32,"Key Gulf gateway with dense India and East Africa links."],["MEL","YMML","Melbourne Airport","Melbourne","Victoria","Australia","Australia/Melbourne",-37.669,144.841,4,2,"OPERATIONAL","VFR",60,"Curfew-free 24/7 Australian hub linking Asia-Pacific and Gulf."],["MEX","MMMX","Mexico City International Airport","Mexico City","CDMX","Mexico","America/Mexico_City",19.4363,-99.0721,2,2,"REDUCED_CAPACITY","VFR",52,"High-elevation hub with coordinated slot caps for safety margin."],["MIA","KMIA","Miami International Airport","Miami","Florida","United States","America/New_York",25.7959,-80.287,3,4,"OPERATIONAL","VFR",80,"Gateway between North America, Caribbean, and South America."],["MNL","RPLL","Ninoy Aquino International Airport","Manila","Metro Manila","Philippines","Asia/Manila",14.5086,121.0198,4,2,"REDUCED_CAPACITY","VFR",44,"High-utilization archipelago hub with intersecting runway slots."],["MUC","EDDM","Munich Airport","Munich","Bavaria","Germany","Europe/Berlin",48.3538,11.7861,2,2,"OPERATIONAL","VFR",76,"Central European widebody hub with efficient parallel runways."],["MXP","LIMC","Milan Malpensa Airport","Milan","Lombardy","Italy","Europe/Rome",45.6306,8.7281,2,2,"OPERATIONAL","VFR",58,"Northern Italy cargo and long-haul international hub."],["MYQ","VOMY","Mysuru Airport","Mysuru","Karnataka","India","Asia/Kolkata",12.23,76.6558,1,1,"OPERATIONAL","VFR",8,"Regional Karnataka airport handling turboprop connectivity."],["NAG","VANP","Dr. Babasaheb Ambedkar International Airport","Nagpur","Maharashtra","India","Asia/Kolkata",21.0922,79.0472,1,1,"OPERATIONAL","VFR",18,"Central India cargo and MRO hub positioned on the zero-mile corridor."],["NBO","HKJK","Jomo Kenyatta International Airport","Nairobi","Nairobi","Kenya","Africa/Nairobi",-1.3192,36.9278,2,1,"OPERATIONAL","VFR",32,"East African gateway connecting sub-Saharan corridors with Mumbai and Gulf."],["NRT","RJAA","Narita International Airport","Tokyo","Chiba","Japan","Asia/Tokyo",35.7647,140.3864,3,2,"OPERATIONAL","VFR",68,"Long-haul trans-Pacific and South Asia gateway for Greater Tokyo."],["ORD","KORD","O'Hare International Airport","Chicago","Illinois","United States","America/Chicago",41.9742,-87.9073,4,8,"OPERATIONAL","VFR",108,"Eight-runway Midwest megahub handling domestic and international waves."],["PAT","VEPT","Jay Prakash Narayan International Airport","Patna","Bihar","India","Asia/Kolkata",25.5913,85.088,1,1,"OPERATIONAL","VFR",16,"Short runway threshold requires strict wet-weather performance planning."],["PEK","ZBAA","Beijing Capital International Airport","Beijing","Beijing","China","Asia/Shanghai",40.0799,116.6031,3,3,"OPERATIONAL","VFR",80,"Northern China flagship international gateway."],["PNQ","VAPO","Pune International Airport","Pune","Maharashtra","India","Asia/Kolkata",18.5822,73.9197,2,1,"OPERATIONAL","VFR",22,"Joint-use civil enclave with coordinated defense runway windows."],["PVG","ZSPD","Shanghai Pudong International Airport","Shanghai","Shanghai","China","Asia/Shanghai",31.1443,121.8083,2,5,"OPERATIONAL","MVFR",84,"Eastern China intercontinental hub handling global cargo and passenger banks."],["RJA","VORY","Rajahmundry Airport","Rajahmundry","Andhra Pradesh","India","Asia/Kolkata",17.1104,81.8182,1,1,"OPERATIONAL","VFR",10,"Godavari basin regional airport with ATR-72 and A320 operations."],["RPR","VERP","Swami Vivekananda Airport","Raipur","Chhattisgarh","India","Asia/Kolkata",21.1804,81.7388,1,1,"OPERATIONAL","VFR",12,"Primary commercial airport serving Chhattisgarh."],["RUH","OERK","King Khalid International Airport","Riyadh","Riyadh","Saudi Arabia","Asia/Riyadh",24.9576,46.6988,5,2,"OPERATIONAL","VFR",52,"Central Arabian hub with rapid international expansion."],["SCL","SCEL","Arturo Merino Benítez International Airport","Santiago","Metropolitan","Chile","America/Santiago",-33.393,-70.7858,2,2,"OPERATIONAL","VFR",42,"Gateway linking South America with Oceania, Europe, and North America."],["SEA","KSEA","Seattle-Tacoma International Airport","Seattle","Washington","United States","America/Los_Angeles",47.4502,-122.3088,1,3,"OPERATIONAL","MVFR",72,"Pacific Northwest international hub serving Asia and Europe."],["SFO","KSFO","San Francisco International Airport","San Francisco","California","United States","America/Los_Angeles",37.6213,-122.379,4,4,"OPERATIONAL","MVFR",82,"Major Pacific and India non-stop gateway; marine layer flow monitored."],["SHJ","OMSJ","Sharjah International Airport","Sharjah","Sharjah","United Arab Emirates","Asia/Dubai",25.3286,55.5172,1,1,"OPERATIONAL","VFR",28,"High-frequency India-UAE low-cost and cargo hub."],["SHL","VEBI","Shillong Airport","Shillong","Meghalaya","India","Asia/Kolkata",25.7036,91.9787,1,1,"OPERATIONAL","MVFR",6,"Plateau regional airfield handling turboprop services."],["SIN","WSSS","Singapore Changi Airport","Singapore","Central","Singapore","Asia/Singapore",1.3644,103.9915,4,2,"OPERATIONAL","VFR",72,"Primary Southeast Asian super-hub connecting India and Oceania."],["STV","VASU","Surat International Airport","Surat","Gujarat","India","Asia/Kolkata",21.1141,72.7418,1,1,"OPERATIONAL","VFR",14,"Coastal Gujarat international airport with Gulf and domestic sectors."],["SXR","VISR","Sheikh ul-Alam International Airport","Srinagar","Jammu and Kashmir","India","Asia/Kolkata",33.9871,74.7743,1,1,"OPERATIONAL","MVFR",16,"High-elevation valley airfield with winter de-icing and visibility monitoring."],["SYD","YSSY","Sydney Kingsford Smith Airport","Sydney","NSW","Australia","Australia/Sydney",-33.9461,151.1772,3,3,"OPERATIONAL","VFR",80,"Australia primary international hub subject to night curfew window."],["TIR","VOTP","Tirupati International Airport","Tirupati","Andhra Pradesh","India","Asia/Kolkata",13.6325,79.5433,1,1,"OPERATIONAL","VFR",12,"High-traffic pilgrimage hub linking southern and northern metros."],["TPE","RCTP","Taiwan Taoyuan International Airport","Taipei","Taoyuan","Taiwan","Asia/Taipei",25.0777,121.2328,2,2,"OPERATIONAL","VFR",56,"East Asia bridge linking North America and Southeast Asia."],["TRV","VOTV","Thiruvananthapuram International Airport","Thiruvananthapuram","Kerala","India","Asia/Kolkata",8.4821,76.9201,2,1,"OPERATIONAL","VFR",20,"Southernmost major international airport with frequent Gulf and Sri Lanka sectors."],["TRZ","VOTR","Tiruchirappalli International Airport","Tiruchirappalli","Tamil Nadu","India","Asia/Kolkata",10.7654,78.7097,1,1,"OPERATIONAL","VFR",14,"High-volume Southeast Asia and Gulf international terminal."],["UDR","VAUD","Maharana Pratap Airport","Udaipur","Rajasthan","India","Asia/Kolkata",24.6177,73.8961,1,1,"OPERATIONAL","VFR",12,"Mewar tourism gateway with peak seasonal narrowbody waves."],["VGA","VOBZ","Vijayawada International Airport","Vijayawada","Andhra Pradesh","India","Asia/Kolkata",16.5304,80.7968,2,1,"OPERATIONAL","VFR",14,"Capital-region gateway serving Andhra Pradesh and Gulf corridors."],["VIE","LOWW","Vienna International Airport","Vienna","Lower Austria","Austria","Europe/Vienna",48.1103,16.5697,3,2,"OPERATIONAL","VFR",54,"Central-Eastern Europe transfer hub."],["VNS","VEBN","Lal Bahadur Shastri International Airport","Varanasi","Uttar Pradesh","India","Asia/Kolkata",25.4524,82.8593,1,1,"OPERATIONAL","VFR",16,"Cultural and tourism hub with strong domestic and regional international links."],["YVR","CYVR","Vancouver International Airport","Vancouver","British Columbia","Canada","America/Vancouver",49.1967,-123.1815,2,3,"OPERATIONAL","MVFR",60,"Trans-Pacific Canadian gateway linking North America and Asia."],["YYZ","CYYZ","Toronto Pearson International Airport","Toronto","Ontario","Canada","America/Toronto",43.6777,-79.6248,2,5,"OPERATIONAL","VFR",84,"Canada primary international hub connecting Europe, Asia, and India."],["ZRH","LSZH","Zurich Airport","Zurich","Zurich","Switzerland","Europe/Zurich",47.4647,8.5492,1,3,"OPERATIONAL","VFR",60,"Alpine gateway with strict intersecting runway sequencing."]];

const AIRLINES = [
  ['6E', 'IndiGo'],
  ['AI', 'Air India'],
  ['QP', 'Akasa Air'],
  ['EK', 'Emirates'],
  ['QR', 'Qatar Airways'],
  ['SQ', 'Singapore Airlines'],
  ['LH', 'Lufthansa'],
  ['BA', 'British Airways'],
  ['AF', 'Air France'],
  ['TK', 'Turkish Airlines'],
  ['DL', 'Delta Air Lines'],
  ['UA', 'United Airlines'],
] as const;

const AIRCRAFT_TYPES = ['A320neo', 'A321neo', 'B737 MAX 8', 'B787-9', 'A350-900', 'B777-300ER'] as const;
const PARTNER_HUBS = ['HYD', 'BOM', 'DEL', 'DXB', 'DOH', 'SIN', 'LHR', 'FRA', 'IST', 'JFK', 'HND', 'SYD'] as const;
const GATE_STATUSES = ['OCCUPIED', 'AVAILABLE', 'OCCUPIED', 'AVAILABLE', 'RESERVED', 'MAINTENANCE'] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function ensureGlobalAirportsSeeded(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM airports').get() as { cnt: number };
  if (existing.cnt >= 128) return;

  const now = new Date().toISOString();

  db.exec('BEGIN;');
  try {
    const insertAirport = db.prepare(`
      INSERT OR IGNORE INTO airports (
        iata_code, icao_code, name, city, state, country, timezone,
        latitude, longitude, terminals_count, runways_count, runway_status,
        weather_mode, slot_capacity_per_hour, operational_notes, is_active,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    const insertGate = db.prepare(`
      INSERT OR IGNORE INTO gates (
        id, airport_code, terminal, gate_code, stand_type,
        aircraft_compatibility, status, data_source, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
    `);

    const insertFlight = db.prepare(`
      INSERT OR IGNORE INTO flights (
        id, airport_code, flight_number, airline, direction,
        origin_code, destination_code, aircraft_type, gate_code,
        scheduled_hour, scheduled_time, estimated_time, status,
        delay_minutes, passenger_count, data_source, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
    `);

    const insertCrew = db.prepare(`
      INSERT OR IGNORE INTO crew_members (
        id, airport_code, employee_code, full_name, role,
        availability, duty_hours_used, duty_hours_limit, data_source, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
    `);

    const insertDisruption = db.prepare(`
      INSERT OR IGNORE INTO disruptions (
        id, airport_code, flight_id, title, category,
        severity, status, affected_passengers, summary, data_source,
        detected_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?, ?)
    `);

    GLOBAL_AIRPORTS.forEach((a, idx) => {
      const [iata, icao, name, city, state, country, tz, lat, lng, terminals, runways, runwayStatus, weatherMode, slots, notes] = a;
      insertAirport.run(
        iata, icao, name, city, state, country, tz,
        lat, lng, terminals, runways, runwayStatus, weatherMode, slots, notes,
        now, now
      );

      for (let g = 1; g <= 6; g++) {
        const gateCode = `G${pad2(g)}`;
        const terminal = g > 3 && terminals > 1 ? 'T2' : 'T1';
        const standType = g <= 4 ? 'CONTACT' : 'REMOTE';
        const compat = g % 2 === 0 ? 'B787/A350' : 'A320/B737';
        const status = GATE_STATUSES[(idx + g) % GATE_STATUSES.length];
        insertGate.run(`${iata}-${gateCode}`, iata, terminal, gateCode, standType, compat, status, now);
      }

      for (let f = 0; f < 4; f++) {
        const al = AIRLINES[(idx + f * 3) % AIRLINES.length];
        const direction = f % 2 === 0 ? 'DEPARTURE' : 'ARRIVAL';
        let partner = PARTNER_HUBS[(idx + f * 5) % PARTNER_HUBS.length];
        if (partner === iata) partner = iata === 'HYD' ? 'BOM' : 'HYD';
        const origin = direction === 'DEPARTURE' ? iata : partner;
        const dest = direction === 'DEPARTURE' ? partner : iata;
        const hour = 8 + f * 3;
        const min = (idx * 7 + f * 15) % 60;
        const sched = `${pad2(hour)}:${pad2(min)}`;
        const delayed = f === 1;
        const delayMins = delayed ? 20 + ((idx % 4) * 10) : 0;
        const estMinTotal = hour * 60 + min + delayMins;
        const est = `${pad2(Math.floor(estMinTotal / 60) % 24)}:${pad2(estMinTotal % 60)}`;
        const status = delayed ? 'DELAYED' : f === 2 ? 'BOARDING' : 'ON_TIME';
        const aircraft = AIRCRAFT_TYPES[(idx + f) % AIRCRAFT_TYPES.length];
        const gateCode = `G${pad2(f + 1)}`;
        const pax = 140 + ((idx * 13 + f * 29) % 140);
        const flightId = `${iata}-FLT-${pad2(f + 1)}`;
        const flightNo = `${al[0]}-${300 + ((idx * 7 + f * 101) % 699)}`;

        insertFlight.run(
          flightId, iata, flightNo, al[1], direction,
          origin, dest, aircraft, gateCode,
          hour, sched, est, status, delayMins, pax, now
        );

        if (delayed) {
          const sev = weatherMode === 'LVP' || runwayStatus !== 'OPERATIONAL' ? 'HIGH' : 'MEDIUM';
          const cat = weatherMode !== 'VFR' ? 'WEATHER' : 'TURNAROUND';
          insertDisruption.run(
            `${iata}-DSP-01`,
            iata,
            flightId,
            `${flightNo} turnaround & corridor delay at ${iata}`,
            cat,
            sev,
            'ACTIVE',
            pax,
            `${flightNo} (${origin}→${dest}) delayed ${delayMins} min under ${weatherMode} conditions at ${city}.`,
            now,
            now
          );
        }
      }

      const crewSpecs: Array<[string, string, string, string, number, number]> = [
        ['C101', `Capt. ${city.split(' ')[0]} Lead`, 'CAPTAIN', 'AVAILABLE', 3.2, 10],
        ['F201', `FO ${iata} Ops`, 'FIRST_OFFICER', 'ON_DUTY', 6.4, 10],
        ['B301', `Cabin Lead ${iata}`, 'CABIN_CREW', 'AVAILABLE', 4.1, 12],
        ['G401', `Ramp Lead ${iata}`, 'GROUND_CREW', 'AVAILABLE', 3.5, 8],
      ];
      for (const [code, fullName, role, avail, used, limit] of crewSpecs) {
        insertCrew.run(`${iata}-${code}`, iata, `${iata}-${code}`, fullName, role, avail, used, limit, now);
      }
    });

    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}
