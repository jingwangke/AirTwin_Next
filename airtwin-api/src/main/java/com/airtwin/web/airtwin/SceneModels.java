package com.airtwin.web.airtwin;

import java.util.HashSet;
import java.util.List;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import com.airtwin.common.exception.ServiceException;

/** Version 1 configuration contract. Coordinates are local east/north/up metres. */
public final class SceneModels
{
    private SceneModels() {}

    public enum AntennaPattern { OMNI, SECTOR }

    public record Bounds(
            @NotNull @DecimalMin("-180") @DecimalMax("180") Double originLongitude,
            @NotNull @DecimalMin("-90") @DecimalMax("90") Double originLatitude,
            @NotNull @DecimalMin("0.1") @DecimalMax("100000") Double widthM,
            @NotNull @DecimalMin("0.1") @DecimalMax("100000") Double lengthM,
            @NotNull @DecimalMin("0.1") @DecimalMax("20000") Double maxAltitudeM) {}

    public record Sector(
            @NotBlank @Pattern(regexp="[A-Za-z0-9_-]{1,64}") String id,
            @NotNull AntennaPattern pattern,
            @NotNull @DecimalMin("0") @DecimalMax(value="360", inclusive=false) Double azimuthDeg,
            @NotNull @DecimalMin("-90") @DecimalMax("90") Double mechanicalTiltDeg,
            @NotNull @DecimalMin("-90") @DecimalMax("90") Double electricalTiltDeg,
            @NotNull @DecimalMin("-100") @DecimalMax("100") Double txPowerDbm,
            @NotNull @DecimalMin("-30") @DecimalMax("60") Double antennaGainDbi,
            @NotNull @DecimalMin("1") @DecimalMax("100000") Double frequencyMhz,
            @NotNull @DecimalMin("0.001") @DecimalMax("2000") Double bandwidthMhz,
            @NotNull @Min(1) @Max(256) Integer txPorts) {}

    public record BaseStation(
            @NotBlank @Pattern(regexp="[A-Za-z0-9_-]{1,64}") String id,
            @NotBlank @Size(max=100) String name,
            @NotNull @DecimalMin("0") @DecimalMax("100000") Double xM,
            @NotNull @DecimalMin("0") @DecimalMax("100000") Double yM,
            @NotNull @DecimalMin("0") @DecimalMax("20000") Double heightM,
            @NotNull @Size(min=1, max=16) List<@NotNull @Valid Sector> sectors) {}

    public record GeometrySettings(
            @NotBlank @Pattern(regexp="WGS84|LOCAL_ENU") String inputCoordinates,
            @NotBlank @Size(max=64) String heightField) {}

    public record Document(
            @NotBlank @Size(max=100) String name,
            @Size(max=2000) String description,
            @NotNull @Valid Bounds bounds,
            @NotNull @Size(max=500) List<@NotNull @Valid BaseStation> baseStations,
            @Pattern(regexp="[0-9a-fA-F-]{36}") String buildingAssetId,
            @Valid GeometrySettings geometrySettings,
            @Pattern(regexp="[a-z0-9_-]{1,40}") String cityMapRegion) {
        public Document(String name,String description,Bounds bounds,List<BaseStation> baseStations,String buildingAssetId,GeometrySettings geometrySettings) {
            this(name,description,bounds,baseStations,buildingAssetId,geometrySettings,null);
        }
    }

    public record Update(@NotNull @Min(1) Integer expectedVersion, @NotNull @Valid Document document) {}

    /** Cross-field rules run after bean validation; zero tilt is a valid, retained value. */
    public static void validate(Document document)
    {
        var stationIds = new HashSet<String>();
        for (var station : document.baseStations())
        {
            if (!stationIds.add(station.id())) bad("Duplicate base station id");
            if (station.xM() > document.bounds().widthM() || station.yM() > document.bounds().lengthM()
                    || station.heightM() > document.bounds().maxAltitudeM()) bad("Base station lies outside scene bounds");
            var sectorIds = new HashSet<String>();
            for (var sector : station.sectors())
            {
                if (!sectorIds.add(sector.id())) bad("Duplicate sector id within base station");
                if (Math.abs(sector.mechanicalTiltDeg() + sector.electricalTiltDeg()) > 90)
                    bad("Total tilt must be between -90 and 90 degrees");
                if (sector.bandwidthMhz() > sector.frequencyMhz()) bad("Bandwidth cannot exceed carrier frequency");
                // OMNI explicitly means an isotropic model in this API, not a vertical dipole pattern.
                if (sector.pattern() == AntennaPattern.OMNI
                        && (sector.azimuthDeg() != 0 || sector.mechanicalTiltDeg() != 0 || sector.electricalTiltDeg() != 0))
                    bad("OMNI requires zero azimuth and tilt; use SECTOR for a directional antenna");
            }
        }
    }

    private static void bad(String message) { throw new ServiceException(message, 400); }
}
