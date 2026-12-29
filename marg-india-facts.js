// Dated India facts, each read from an official page. Only the ones matching the
// question are sent with it. To add one, give its source and the day you checked.
(function () {
  var CHECKED = '2026-12-29';
  var FACTS = [
    { id: 'upi-limit', about: /\bupi\b/i, checked: CHECKED,
      source: 'https://newsonair.gov.in/npci-announces-new-upi-p2m-transaction-limit-to-take-effect-september-15/',
      text: 'UPI person-to-person transfers: up to Rs 1 lakh a day. Since 15 September 2025 some verified merchant categories (such as insurance, capital markets, travel) go higher, up to Rs 10 lakh a day. A bank may set a lower limit.' },
    { id: 'income-tax-new-regime', about: /\b(?:income[- ]?tax|tax (?:slabs?|regime|rebate)|itr|87a)\b/i, checked: CHECKED,
      source: 'https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1',
      text: 'New tax regime for income earned April 2025 to March 2026 (AY 2026-27): nil up to Rs 4 lakh, then 5% to 8 lakh, 10% to 12 lakh, 15% to 16 lakh, 20% to 20 lakh, 25% to 24 lakh, 30% above. Section 87A rebate up to Rs 60,000 when taxable income is not above Rs 12 lakh. For a later year, say it needs confirming.' },
    { id: 'msme-size', about: /\b(?:msme|udyam|(?:micro|small|medium) (?:business|enterprise))\b/i, checked: CHECKED,
      source: 'https://udyamregistration.gov.in/',
      text: 'MSME size from 1 April 2025 (investment and turnover both within): micro Rs 2.5 crore and Rs 10 crore; small Rs 25 crore and Rs 100 crore; medium Rs 125 crore and Rs 500 crore.' },
    { id: 'udyam-free', about: /\b(?:msme|udyam)\b/i, checked: CHECKED,
      source: 'https://udyamregistration.gov.in/',
      text: 'Udyam (MSME) registration is free, online and self-declared. No agent or site needs to be paid for it.' },
    { id: 'consumer-helpline', about: /\b(?:refund(?:ed)?|consumer (?:complaint|court|rights|helpline)|defective|overcharg\w*|warranty)\b/i, checked: CHECKED,
      source: 'https://consumerhelpline.gov.in/',
      text: 'National Consumer Helpline: call 1915 (toll free, 8 AM to 8 PM) or 1800-11-4000 to complain about a seller or service.' },
    { id: 'cyber-fraud', about: /\b(?:scam\w*|fraud\w*|phishing|hacked|fake (?:upi|link|call|app)|cyber ?crime|otp)\b/i, checked: CHECKED,
      source: 'https://cybercrime.gov.in/',
      text: 'Money lost to online or UPI fraud: call 1930 at once and file a complaint at cybercrime.gov.in; also tell the bank.' }
  ];

  function note(message) {
    var text = String(message || '');
    if (/\b(?:passage|essay|mock|rc)\b/i.test(text)) return '';
    var found = FACTS.filter(function (fact) { return fact.about.test(text); });
    if (!found.length) return '';
    return '\n\nCHECKED INDIA FACTS (use what answers the question; newer retrieved sources win; give the official link):\n' +
      found.map(function (fact) { return '- ' + fact.text + ' Source: ' + fact.source + ' (checked ' + fact.checked + ')'; }).join('\n');
  }

  window.MargIndiaFacts = { facts: FACTS, note: note };
})();
