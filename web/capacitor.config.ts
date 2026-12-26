import type { CapacitorConfig } from '@capacitor/cli'

// One Android app for every role. The screens are packed inside it; .\build-app.ps1 builds the APK.
const config: CapacitorConfig = {
  appId: 'in.dharti.app', appName: 'Dharti', webDir: 'dist-app', loggingBehavior: 'none',
  android: { backgroundColor: '#123B29' },
  plugins: { SystemBars: { insetsHandling: 'css', style: 'DARK' } },
}
export default config
