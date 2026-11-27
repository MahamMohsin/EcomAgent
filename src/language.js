// Lightweight English/Roman Urdu routing; no model request or quota is needed.
export function replyLanguage(text, previous = 'en') {
  const t = String(text).toLowerCase();
  if (/\b(?:reply|respond|answer|speak)(?:\s+\w+){0,2}\s+(?:in\s+)?english\b/.test(t)) return 'en';
  if (/\b(?:reply|respond|answer|speak)(?:\s+\w+){0,2}\s+(?:in\s+)?roman\s+urdu\b/.test(t)) return 'ur-Latn';
  if (/\b(?:mujhe|mujhay|muje|chahiye|chahye|chahiyen|mera|meri|mere|hamara|hamari|aap|apka|aapka|apki|aapki|kya|kia|kahan|kab|kitna|kitne|kitni|hai|hain|ho|hoga|hogi|hain|karna|kardo|krdo|karein|bhej|bhejna|tak|liye|shukriya|bhai|ammi|abbu|jumma|jumeraat|itwar|hazar|hazaar|din|kal|aaj|nahi|nahin|mein|karo|kar)\b/.test(t)) return 'ur-Latn';
  if (/\b(?:i|we|my|our|need|want|please|what|when|where|how|can|could|would|hello|hi|thanks|thank|tomorrow|today|by|under|within|delivery|send)\b/.test(t)) return 'en';
  return previous === 'ur-Latn' ? previous : 'en';
}

export function languageInstruction(language) {
  return language === 'ur-Latn'
    ? 'REPLY LANGUAGE FOR THIS TURN: Roman Urdu (Urdu written using Latin letters). Write conversational sentences in Roman Urdu; preserve catalog names, order IDs, amounts, dates and status labels exactly. Do not use Urdu script. Do not let earlier English assistant replies override this choice.'
    : 'REPLY LANGUAGE FOR THIS TURN: English. Write the entire conversational reply in English. Do not add Roman Urdu phrases or greetings. Preserve catalog names, order IDs, amounts, dates and status labels exactly. Do not let earlier Roman Urdu assistant replies override this choice.';
}

// Only translate known offline templates. Facts/IDs/prices stay unchanged.
export function localizeOffline(text, language) {
  if (language !== 'ur-Latn') return text;
  const exact = new Map([
    ['Choose one specific catalog product.', 'Catalog se aik product select karein.'],
    ['How many items do you need? Enter a whole number from 1 to 1000.', 'Kitne items chahiye? 1 se 1000 tak poora number batayein.'],
    ['What is your total budget in PKR?', 'Aapka total budget PKR mein kitna hai?'],
    ['When do you need delivery? Use YYYY-MM-DD or a weekday.', 'Delivery kab chahiye? YYYY-MM-DD ya din ka naam batayein.'],
    ['Please choose a future delivery deadline.', 'Delivery ke liye aanay wali tareekh select karein.'],
    ['Which one would you like?', 'Aap kaunsa product lena chahein ge?'],
    ['Here are some alternatives within your budget:', 'Aapke budget mein ye doosray options hain:'],
    ['Here are some options from our catalog that fit:', 'Hamare catalog se ye options aapke budget mein hain:'],
    ['Sorry, I could not find a matching product in stock at that price.', 'Is budget mein matching product stock mein nahi mila.'],
    ["Sorry, I couldn't understand that message (offline demo mode understands simple patterns only).", 'Maaf karein, ye message samajh nahi aaya. Offline mode sirf simple patterns samajhta hai.'],
    ['Could you tell me the product, quantity, total budget and delivery date?', 'Product, quantity, total budget aur delivery ki tareekh batayein.'],
    ['Order not found.', 'Ye order nahi mila.'],
    ['How would you like to pay: cash on delivery (COD) or bank transfer?', 'Payment kaise karein ge: cash on delivery (COD) ya bank transfer?'],
    [' Payment: bank transfer (account details are in the order brief).', ' Payment: bank transfer (account details order brief mein hain).'],
    [' Payment: cash on delivery.', ' Payment: cash on delivery.'],
    ['Delivery deadline has passed.', 'Delivery ki deadline guzar chuki hai.'],
    ['Courier transit is overdue under the saved delivery policy.', 'Saved delivery policy ke mutabiq courier transit mein dair ho gayi hai.'],
    ['Remaining preparation and delivery may exceed the agreed deadline under the saved service calendar.', 'Shop aur delivery timings ke mutabiq baqi kaam agreed deadline se aagay ja sakta hai.'],
  ]);
  let result = text;
  for (const [english, roman] of exact) result = result.split(english).join(roman);
  return result
    .replace(/Ready to review: (.*?)\. Delivery by (.*?)\.( Payment: [^\n]*?\.)? Press "Confirm & place order" to place it\./g, 'Order review karein: $1. Delivery $2 tak.$3 Order dene ke liye "Confirm & place order" dabayein.')
    .replace(/([^\n]+): only (\d+) available\. Choose another product or lower the quantity\./g, '$1: sirf $2 available hain. Doosra product select karein ya quantity kam karein.')
    .replace(/Total is Rs\. (\d+), above your Rs\. (\d+) budget\. Increase the budget or revise the order\./g, 'Total Rs. $1 hai, jo aapke Rs. $2 budget se zyada hai. Budget barhayein ya order change karein.')
    .replace(/So far I have: (.*?)\./g, 'Ab tak ye details hain: $1.')
    .replace(/Try writing it like: .*?(?=\n|$)/g, 'Aise likhein: "2 custom mugs, budget 2000, jumma tak".')
    .replace(/ each \((\d+) in stock\)/g, ' har item ($1 stock mein)')
    .replace(/Please share the order ID \(for example EC-1A2B3C4D\) so I can check the exact order\. I do not guess which order you mean\./g, 'Order ID batayein (misal EC-1A2B3C4D), taake sahi order check kar sakoon.')
    .replace(/Order (.*?) is currently (.*?), since (.*?) PKT\. Delivery deadline: (.*?) PKT\./g, 'Order $1 abhi $2 mein hai, $3 PKT se. Delivery deadline: $4 PKT.')
    .replace(/ Next stage: (.*?)\./g, ' Agla stage: $1.')
    .replace(/Prepared: (.*?)\. Press "Apply" to make this change\. Nothing has changed yet\./g, 'Tayyar hai: $1. Ye change karne ke liye "Apply" dabayein. Abhi kuch change nahi hua.')
    .replace(/Could not prepare that: /g, 'Ye tayyar nahi ho saka: ')
    .replace(/(EC-[A-Z0-9]{8}) is (\w+); it can only move to (\w+) next \(not (\w+)\)\./g, '$1 abhi $2 hai; ye sirf $3 par ja sakta hai ($4 par nahi).')
    .replace(/To add a product I need at least its name and price\. Example: /g, 'Product add karne ke liye kam az kam naam aur price batayein. Misal: ')
    .replace(/ Attention: /g, ' Tawajjoh: ')
    .replace(/(Confirmed|Production|Packed|Shipped) has exceeded its expected working-hour duration \(shop hours 9am–9pm PKT\)\./g, '$1 ki expected working duration guzar gayi hai; shop timings 9am–9pm PKT hain.')
    .replace(/(Confirmed|Production|Packed|Shipped) for (\d+) hours; expected at most (\d+) hours\./g, '$1 mein $2 ghantay ho gaye; expected duration $3 ghantay hai.')
    .replace(/(-?\d+) hours until delivery; allow approximately (\d+) hours for remaining stages\./g, 'Delivery tak $1 ghantay baqi hain; baqi stages ke liye taqreeban $2 ghantay chahiye.')
    .replace(/There (?:is 1 order|are (\d+) orders) in (\w+)(: [^.]+)?\./g, (_, count, status, ids = '') => `${status} mein ${count || 1} order hain${ids}.`);
}
