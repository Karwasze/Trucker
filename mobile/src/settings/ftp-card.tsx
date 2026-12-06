import { useState } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';

import { localDate } from '@/api/client';
import type { FTP } from '@/api/types';
import { ThemedText } from '@/components/themed-text';
import { Card } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useQuery } from '@/hooks/use-query';
import { useTheme } from '@/hooks/use-theme';
import { useSettings } from '@/settings/settings-context';

/** The most an FTP can be, as the server takes it. */
const MAX_FTP = 2000;

/**
 * Watts typed into the field: undefined when empty, NaN when not a whole
 * number of watts the server takes.
 */
export function parseWatts(text: string): number | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const watts = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
  return watts > 0 && watts <= MAX_FTP ? watts : NaN;
}

/**
 * The cycling FTP rides are described by, as of today, so a retest updates
 * the rides from today on and leaves earlier ones as they were. Saved when
 * the field is left.
 */
export function FtpCard() {
  const { api, serverUrl } = useSettings();
  const ftp = useQuery(`ftp:${serverUrl}`, () => api.ftp(localDate()));
  if (ftp.data === undefined) return null;
  // Keyed so the field starts from what's saved.
  return <FtpInput key={String(ftp.data?.watts)} saved={ftp.data} onSaved={ftp.refresh} />;
}

function FtpInput({ saved, onSaved }: { saved: FTP | null; onSaved: () => void }) {
  const { api } = useSettings();
  const theme = useTheme();
  const [text, setText] = useState(saved ? String(saved.watts) : '');
  const watts = parseWatts(text);
  const invalid = Number.isNaN(watts);

  const save = async () => {
    if (watts === undefined || invalid || watts === saved?.watts) return;
    try {
      await api.setFTP(localDate(), watts);
      onSaved();
    } catch (e) {
      Alert.alert("Couldn't save FTP", (e as Error).message);
    }
  };

  return (
    <Card>
      <View style={styles.row}>
        <ThemedText style={{ flex: 1 }}>FTP</ThemedText>
        <TextInput
          value={text}
          onChangeText={setText}
          onBlur={save}
          onSubmitEditing={save}
          placeholder="W"
          placeholderTextColor={theme.textSecondary}
          keyboardType="number-pad"
          returnKeyType="done"
          accessibilityLabel="FTP in watts"
          style={[
            styles.input,
            { color: theme.text, backgroundColor: theme.backgroundSelected },
            invalid && { borderWidth: 1, borderColor: theme.danger },
          ]}
        />
      </View>
      <ThemedText type="small" style={{ color: invalid ? theme.danger : theme.textSecondary }}>
        {invalid
          ? `Enter your FTP in whole watts, up to ${MAX_FTP}.`
          : 'Planned rides from today show power targets in watts instead of heart rate zones.'}
      </ThemedText>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  input: {
    width: 96,
    height: 40,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    fontSize: 16,
    textAlign: 'right',
  },
});
