import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

// Flat config replaces a rule's options when two blocks match the same file, so a block that
// narrows `no-restricted-imports` must repeat this pattern.
const apiBoundaryPattern = {
  regex: '^(@mithra/api-client|axios)($|/)|(^|/)packages/api-client($|/)',
  message: 'Import API behavior from @/shared/api (AGENTS.md, "API placement rules").',
}

// Same replacement rule as above: every `no-restricted-imports` block for app source repeats these.
const rawApiPrimitivePaths = ['@/shared/api', '@/shared/api/client'].map((name) => ({
  name,
  importNames: ['apiGet', 'apiPost', 'apiPut', 'apiPatch', 'apiDelete', 'apiRequest'],
  message: 'Call a domain service from @/shared/api instead of a raw HTTP primitive (AGENTS.md).',
}))

const contextStoreMessage =
  'Setup steps read their store through OnboardingStoreContext; use its context hooks (AGENTS.md).'

export default tseslint.config(
  { ignores: ['dist', 'design-reference', 'apps', 'packages/api-client/src/schema.d.ts'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      // Classic hooks rules only. Plugin v7 "recommended" also enables
      // set-state-in-effect, which rejects normal data-fetch reset patterns.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // tsc already enforces unused locals; keep ESLint focused on hooks/React.
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
  {
    files: ['packages/api-client/src/**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    rules: {
      // tsc enforces unused locals here too.
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/shared/api/**', 'src/test/**', 'src/shared/auth/store/auth-store.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [apiBoundaryPattern], paths: rawApiPrimitivePaths },
      ],
    },
  },
  {
    files: [
      'src/modules/vendor/components/onboarding/CatalogSteps.tsx',
      'src/modules/vendor/components/onboarding/OperationsSteps.tsx',
      'src/modules/vendor/components/onboarding/StoreSteps.tsx',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [apiBoundaryPattern],
          paths: [
            ...rawApiPrimitivePaths,
            ...['../../store/onboarding-store', '@/modules/vendor/store/onboarding-store'].map(
              (name) => ({ name, importNames: ['useOnboardingStore'], message: contextStoreMessage }),
            ),
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...['arguments.0.value', 'arguments.0.source.value'].map((specifier) => ({
          selector: `CallExpression[callee.object.name='vi'][callee.property.name=/^(mock|doMock)$/][${specifier}='@/shared/api']`,
          message:
            "Stub at the service seam with vi.spyOn and configureApiClient({ useApi }) instead of vi.mock('@/shared/api') (docs/TESTING.md Rule 2).",
        })),
        {
          selector: "CallExpression[callee.object.name='useAuthStore'][callee.property.name='setState']",
          message:
            'Change auth state via applySession() / clearSession() instead of useAuthStore.setState() (docs/TESTING.md Rule 4).',
        },
      ],
    },
  },
)
