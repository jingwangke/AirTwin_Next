package com.airtwin.framework.config;

import java.io.IOException;
import java.util.Properties;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Exact old type aliases only; existing sessions survive the namespace migration. */
final class LegacyRedisTypes
{
    private static final Properties ALIASES = new Properties();
    // Match JSON metadata, never escaped text inside a user-provided string.
    private static final Pattern TYPE = Pattern.compile("(?<!\\\\)\"@type\"\\s*:\\s*\"([A-Za-z0-9_.$]+)\"");
    static
    {
        try (var input = LegacyRedisTypes.class.getResourceAsStream("/legacy-redis-types.properties"))
        {
            if (input == null) throw new IllegalStateException("Missing Redis migration aliases");
            ALIASES.load(input);
        }
        catch (IOException e) { throw new ExceptionInInitializerError(e); }
    }
    private LegacyRedisTypes() {}
    static String migrate(String json)
    {
        Matcher matcher = TYPE.matcher(json);
        StringBuffer result = new StringBuffer();
        while (matcher.find())
        {
            String replacement = ALIASES.getProperty(matcher.group(1));
            if (replacement == null) continue;
            String metadata = matcher.group();
            int start = metadata.lastIndexOf(matcher.group(1));
            matcher.appendReplacement(result, Matcher.quoteReplacement(
                metadata.substring(0, start) + replacement + metadata.substring(start + matcher.group(1).length())));
        }
        matcher.appendTail(result);
        return result.toString();
    }
}
