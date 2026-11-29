// Business vocabularies for the small business profile (stage 8, 2026-11-29).
//
// FIBO_SLICE: core terms of FIBO, the Financial Industry Business Ontology from the EDM Council
// (open, MIT licence): who a business is (legal forms, owners, identifiers), the agreements it
// makes, and the money side (accounts, loans, payments). A slice: labels and short definitions
// written for Dashi; ids follow FIBO's class names under its module prefixes. The full ontology
// is at the source.
// SMALL_BUSINESS: the everyday words of a small business, written for Dashi as an example (not a
// standard), so plain-language prompts land on a concept.
// `same` names the matching concept in another pack ('pack id:label'): the bench draws that crosswalk.
const c = (id, label, broader, alt, same, def) => ({ id, label, ...(broader ? { broader: [broader] } : {}), ...(alt ? { alt } : {}), ...(same ? { same } : {}), ...(def ? { def } : {}) });

export const FIBO_SLICE = {
  id: 'fibo-slice', name: 'FIBO, the Financial Industry Business Ontology: core terms (slice)', short: 'FIBO', sector: 'business',
  licence: 'EDM Council FIBO, MIT licence; this slice written for Dashi', source: 'https://spec.edmcouncil.org/fibo/',
  note: 'Who a business is, the agreements it makes, and the money side, from FIBO’s Foundations (FND), Business Entities (BE), Financial Business and Commerce (FBC) and Loans (LOAN) modules. A slice of the terms; see the EDM Council specification for the full model.',
  concepts: [
    c('FND', 'Foundations'), c('BE', 'Business entities'), c('FBC', 'Financial business and commerce'), c('LOAN', 'Loans'),
    c('fnd:Party', 'Party', 'FND', ['party', 'parties'], null, 'Anyone who takes part in an agreement or a transaction: a person or an organisation.'),
    c('fnd:PartyInRole', 'Party in a role', 'FND', ['customer', 'supplier', 'vendor', 'client', 'counterparty'], null, 'A party seen in one role, such as a customer or a supplier.'),
    c('fnd:Agreement', 'Agreement', 'FND', ['agreement', 'arrangement', 'terms'], null, 'What two or more parties have agreed to do.'),
    c('fnd:Contract', 'Contract', 'FND', ['contract', 'signed contract', 'service agreement', 'lease'], null, 'An agreement the law will hold the parties to.'),
    c('fnd:MonetaryAmount', 'Monetary amount', 'FND', ['amount', 'price', 'cost', 'fee'], null, 'A sum of money in a currency.'),
    c('fnd:Currency', 'Currency', 'FND', ['currency', 'cad', 'usd', 'canadian dollars']),
    c('fnd:Address', 'Address', 'FND', ['address', 'mailing address', 'business address']),
    c('be:LegalPerson', 'Legal person', 'BE', ['legal entity', 'legal person'], null, 'Anyone the law treats as able to hold rights and duties: a person or an incorporated body.'),
    c('be:SoleProprietorship', 'Sole proprietorship', 'BE', ['sole proprietor', 'sole proprietorship', 'self-employed']),
    c('be:Partnership', 'Partnership', 'BE', ['partnership', 'general partnership', 'limited partnership']),
    c('be:PrivatelyHeldCompany', 'Privately held company', 'BE', ['incorporated', 'corporation', 'ltd', 'inc', 'numbered company', 'private company']),
    c('be:Cooperative', 'Cooperative', 'BE', ['co-op', 'cooperative', 'co-operative']),
    c('be:NotForProfitOrganization', 'Not-for-profit organization', 'BE', ['non-profit', 'nonprofit', 'not-for-profit', 'charity', 'society']),
    c('be:Owner', 'Owner', 'BE', ['owner', 'shareholder', 'partner'], null, 'A party that holds part or all of a business.'),
    c('be:BeneficialOwner', 'Beneficial owner', 'BE', ['beneficial owner', 'ultimate owner', 'individual with significant control'], null, 'The person who in the end owns or controls a business, whoever is on paper.'),
    c('be:LegalEntityIdentifier', 'Legal entity identifier', 'BE', ['lei', 'business number', 'bn', 'registration number', 'corporate number'], null, 'A number that identifies a business in a register.'),
    c('fbc:Account', 'Account', 'FBC', ['account', 'bank account', 'chequing account', 'savings account']),
    c('fbc:AccountIdentifier', 'Account identifier', 'FBC', ['account number', 'transit number', 'institution number', 'iban'], null, 'The numbers that point to one account at one bank.'),
    c('fbc:FinancialServiceProvider', 'Financial service provider', 'FBC', ['bank', 'credit union', 'payment processor', 'lender']),
    c('fbc:PaymentCard', 'Payment card', 'FBC', ['credit card', 'debit card', 'card number', 'cvv']),
    c('fbc:Payment', 'Payment', 'FBC', ['payment', 'paid', 'e-transfer', 'deposit']),
    c('loan:Loan', 'Loan', 'LOAN', ['loan', 'line of credit', 'financing', 'term loan'], null, 'Money lent on terms, to be paid back with interest.'),
    c('loan:Borrower', 'Borrower', 'LOAN', ['borrower']), c('loan:Lender', 'Lender', 'LOAN', ['lender']),
    c('loan:Collateral', 'Collateral', 'LOAN', ['collateral', 'security', 'personal guarantee']),
  ],
};

export const SMALL_BUSINESS = {
  id: 'small-business', name: 'Small business: everyday words (Example)', short: 'Small business words', sector: 'business', example: true,
  licence: 'Example, written for Dashi', source: '',
  note: 'An example vocabulary for a small shop, trade or service business: customers, money, people, running the place and duties. Not a standard; pair it with FIBO.',
  concepts: [
    c('customers', 'Customers'), c('money', 'Money'), c('people', 'People who work here'), c('running', 'Running the place'), c('duties', 'Duties'),
    c('customer', 'Customer', 'customers', ['customer', 'customers', 'client', 'clients', 'buyer', 'shopper'], ['fibo-slice:Party in a role']),
    c('customer-list', 'Customer list', 'customers', ['customer list', 'mailing list', 'crm', 'loyalty list', 'email list']),
    c('quote', 'Quote or estimate', 'customers', ['quote', 'estimate', 'proposal', 'work order']),
    c('invoice', 'Invoice', 'money', ['invoice', 'invoices', 'bill', 'receipt', 'statement']),
    c('cash-flow', 'Cash flow', 'money', ['cash flow', 'cashflow', 'runway', 'break-even', 'margin', 'profit']),
    c('tax', 'Tax', 'money', ['hst', 'gst', 'pst', 'sales tax', 'income tax', 'cra', 'tax return', 'write off', 'deduction']),
    c('banking', 'Banking and cards', 'money', ['bank details', 'bank account', 'card payments', 'merchant account'], ['fibo-slice:Account']),
    c('financing', 'Financing', 'money', ['loan', 'line of credit', 'financing', 'small business loan', 'grant for business'], ['fibo-slice:Loan']),
    c('employee', 'Employee', 'people', ['employee', 'employees', 'staff', 'worker', 'crew']),
    c('payroll', 'Payroll and HR records', 'people', ['payroll', 'pay stub', 'sin', 'record of employment', 'performance review', 'disciplinary']),
    c('hiring', 'Hiring', 'people', ['job posting', 'hiring', 'applicant', 'resume', 'interview']),
    c('supplier', 'Supplier', 'running', ['supplier', 'vendor', 'wholesaler', 'distributor'], ['fibo-slice:Party in a role']),
    c('inventory', 'Inventory', 'running', ['inventory', 'stock', 'sku', 'reorder']),
    c('pricing', 'Pricing', 'running', ['pricing', 'price list', 'markup', 'discount', 'sale price']),
    c('marketing', 'Marketing', 'running', ['social post', 'instagram', 'facebook post', 'newsletter', 'ad copy', 'product description']),
    c('contract', 'Contracts and leases', 'running', ['contract', 'lease', 'terms and conditions', 'service agreement'], ['fibo-slice:Contract']),
    c('privacy', 'Customer privacy', 'duties', ['pipeda', 'privacy policy', 'consent to email', 'casl', 'personal information']),
    c('safety', 'Workplace safety', 'duties', ['workplace safety', 'ohs', 'wcb', 'incident']),
    c('licensing', 'Licences and permits', 'duties', ['business licence', 'permit', 'inspection', 'registration']),
  ],
};
