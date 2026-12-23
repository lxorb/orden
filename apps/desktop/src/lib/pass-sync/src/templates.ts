import { blank } from '@orden/pass/envelope'
import type { Content, FieldKind } from '@orden/pass/types'
import type { IconNode } from 'lucide'
import Award from 'lucide/dist/esm/icons/award.mjs'
import Bitcoin from 'lucide/dist/esm/icons/bitcoin.mjs'
import CarFront from 'lucide/dist/esm/icons/car-front.mjs'
import Database from 'lucide/dist/esm/icons/database.mjs'
import FileBadge from 'lucide/dist/esm/icons/file-badge.mjs'
import FileKey from 'lucide/dist/esm/icons/file-key.mjs'
import IdCardLanyard from 'lucide/dist/esm/icons/id-card-lanyard.mjs'
import KeySquare from 'lucide/dist/esm/icons/key-square.mjs'
import Landmark from 'lucide/dist/esm/icons/landmark.mjs'
import BookUser from 'lucide/dist/esm/icons/book-user.mjs'
import Server from 'lucide/dist/esm/icons/server.mjs'
import Shapes from 'lucide/dist/esm/icons/shapes.mjs'
import Stethoscope from 'lucide/dist/esm/icons/stethoscope.mjs'
import Wifi from 'lucide/dist/esm/icons/wifi.mjs'
import Contact from 'lucide/dist/esm/icons/contact.mjs'
import { newField, newSection } from './item-fields'

interface Template {
  label: string
  icon: IconNode
  content: () => Content
}
function custom(template: string, label: string, icon: IconNode, fields: Record<string, FieldKind>): Template {
  const made = () => Object.entries(fields).map(([name, kind]) => newField(kind, name))
  return { label, icon, content: () => ({ ...blank('custom'), template, sections: [newSection('', made())] }) }
}
export const TEMPLATES: readonly Template[] = [
  { label: 'SSH key', icon: KeySquare, content: () => blank('ssh') },
  { label: 'WiFi network', icon: Wifi, content: () => blank('wifi') },
  custom('api', 'API credential', FileKey, {
    'API key': 'hidden',
    Secret: 'hidden',
    'Expiry date': 'date',
    Permissions: 'text',
  }),
  custom('database', 'Database', Database, {
    Host: 'text',
    Port: 'text',
    Username: 'text',
    Password: 'hidden',
    'Database type': 'text',
  }),
  custom('server', 'Server', Server, {
    'IP address': 'text',
    Hostname: 'text',
    'Operating system': 'text',
    Username: 'text',
    Password: 'hidden',
  }),
  custom('license', 'Software license', FileBadge, {
    'License key': 'hidden',
    'Licensed to': 'text',
    Email: 'text',
    'Expiry date': 'date',
  }),
  custom('bank', 'Bank account', Landmark, {
    'Bank name': 'text',
    'Account holder': 'text',
    'Account number': 'hidden',
    'Routing number': 'hidden',
    IBAN: 'hidden',
    'SWIFT or BIC': 'text',
    PIN: 'hidden',
  }),
  custom('crypto', 'Crypto wallet', Bitcoin, {
    'Wallet name': 'text',
    Address: 'text',
    'Private key': 'hidden',
    'Recovery phrase': 'hidden',
    Network: 'text',
  }),
  custom('driver', 'Driver license', CarFront, {
    'Full name': 'text',
    'License number': 'hidden',
    'Issued by': 'text',
    Class: 'text',
    'Date of birth': 'date',
    'Expiry date': 'date',
  }),
  custom('medical', 'Medical record', Stethoscope, {
    Patient: 'text',
    'Record number': 'hidden',
    Doctor: 'text',
    Conditions: 'text',
    Medications: 'text',
    Allergies: 'text',
  }),
  custom('membership', 'Membership', IdCardLanyard, {
    Organization: 'text',
    'Member name': 'text',
    'Membership number': 'hidden',
    Level: 'text',
    'Expiry date': 'date',
  }),
  custom('passport', 'Passport', BookUser, {
    'Full name': 'text',
    'Passport number': 'hidden',
    Country: 'text',
    'Date of birth': 'date',
    'Place of birth': 'text',
    'Issue date': 'date',
    'Expiry date': 'date',
  }),
  custom('reward', 'Reward program', Award, {
    Program: 'text',
    'Member number': 'hidden',
    Level: 'text',
    Points: 'text',
    'Expiry date': 'date',
  }),
  custom('ssn', 'Social security number', Contact, { 'Full name': 'text', 'Social security number': 'hidden' }),
  { label: 'Start from scratch', icon: Shapes, content: () => blank('custom') },
]
