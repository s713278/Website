/**
 * Sample store customers for Demo mode, in the wire shape `GET /v1/vendors/{vendor_id}/customers`
 * returns. Every person is fictional and every mobile starts with 555 (not a real Indian mobile).
 * Includes 24 entries so both 5-row and 20-row paging span multiple pages.
 */
export type VendorCustomerWire = {
  customer_id: number
  first_name: string
  last_name: string
  country_code: string
  mobile_number: string
}

export const DEMO_VENDOR_CUSTOMERS: readonly VendorCustomerWire[] = [
  { customer_id: 7001, first_name: 'Ananya', last_name: 'Rao', country_code: '+91', mobile_number: '5550000201' },
  { customer_id: 7002, first_name: 'Karthik', last_name: 'Menon', country_code: '+91', mobile_number: '5550000202' },
  { customer_id: 7003, first_name: 'Meera', last_name: 'Nair', country_code: '+91', mobile_number: '5550000203' },
  { customer_id: 7004, first_name: 'Rohan', last_name: 'Kulkarni', country_code: '+91', mobile_number: '5550000204' },
  { customer_id: 7005, first_name: 'Divya', last_name: 'Iyer', country_code: '+91', mobile_number: '5550000205' },
  { customer_id: 7006, first_name: 'Vikram', last_name: 'Shetty', country_code: '+91', mobile_number: '5550000206' },
  { customer_id: 7007, first_name: 'Priya', last_name: 'Deshmukh', country_code: '+91', mobile_number: '5550000207' },
  { customer_id: 7008, first_name: 'Suresh', last_name: 'Hegde', country_code: '+91', mobile_number: '5550000208' },
  { customer_id: 7009, first_name: 'Farhan', last_name: 'Ali', country_code: '+91', mobile_number: '5550000209' },
  { customer_id: 7010, first_name: 'Lakshmi', last_name: 'Devi', country_code: '+91', mobile_number: '5550000210' },
  { customer_id: 7011, first_name: 'Nikhil', last_name: 'Joshi', country_code: '+91', mobile_number: '5550000211' },
  { customer_id: 7012, first_name: 'Sneha', last_name: 'Bhat', country_code: '+91', mobile_number: '5550000212' },
  { customer_id: 7013, first_name: 'Arjun', last_name: 'Verma', country_code: '+91', mobile_number: '5550000213' },
  { customer_id: 7014, first_name: 'Kavya', last_name: 'Reddy', country_code: '+91', mobile_number: '5550000214' },
  { customer_id: 7015, first_name: 'Deepak', last_name: 'Sharma', country_code: '+91', mobile_number: '5550000215' },
  { customer_id: 7016, first_name: 'Pooja', last_name: 'Pillai', country_code: '+91', mobile_number: '5550000216' },
  { customer_id: 7017, first_name: 'Manoj', last_name: 'Gupta', country_code: '+91', mobile_number: '5550000217' },
  { customer_id: 7018, first_name: 'Asha', last_name: 'Kamath', country_code: '+91', mobile_number: '5550000218' },
  { customer_id: 7019, first_name: 'Siddharth', last_name: 'Patel', country_code: '+91', mobile_number: '5550000219' },
  { customer_id: 7020, first_name: 'Neha', last_name: 'Bose', country_code: '+91', mobile_number: '5550000220' },
  { customer_id: 7021, first_name: 'Harish', last_name: 'Gowda', country_code: '+91', mobile_number: '5550000221' },
  { customer_id: 7022, first_name: 'Shruti', last_name: 'Kapur', country_code: '+91', mobile_number: '5550000222' },
  { customer_id: 7023, first_name: 'Tarun', last_name: 'Mittal', country_code: '+91', mobile_number: '5550000223' },
  { customer_id: 7024, first_name: 'Rekha', last_name: 'Chawla', country_code: '+91', mobile_number: '5550000224' },
]
