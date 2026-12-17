import { SingleEvent } from "@r47onfire/game-math";
import { StackEntryKind } from "../../src";

export const preferenceChanged = new SingleEvent<void>();

export interface REPLPreferences {
    errorVerbosity: StackEntryKind;
}
export function applyDefaults(preferences: REPLPreferences): REPLPreferences {
    preferences ??= {} as REPLPreferences;
    preferences.errorVerbosity ??= StackEntryKind.MACRO_EXPANSION_RESULT;
    return preferences;
}
export let globalPreferences: REPLPreferences;
export function updatePreferences(
    updateCB?: (preferences: REPLPreferences) => REPLPreferences,
): REPLPreferences {
    const PREFERENCES_KEY = "backolon.repl";
    let preferences = JSON.parse(localStorage.getItem(PREFERENCES_KEY)!);
    preferences = applyDefaults(preferences);
    if (updateCB) preferences = updateCB(preferences);
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    globalPreferences = preferences;
    preferenceChanged.fire();
    return globalPreferences;
}

// initialize
updatePreferences();
