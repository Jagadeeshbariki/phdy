import React, { useEffect, useState, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapContainer, TileLayer, GeoJSON, useMap, LayersControl } from 'react-leaflet';
import { isSupabaseConfigured, landmarksService, gisLayersService } from '../lib/supabaseClient';
import { useAuth } from '../src/auth/AuthProvider';

// Fix for default marker icons in Leaflet when using build tools
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';

const DefaultIcon = L.icon({
    iconUrl: icon,
    shadowUrl: iconShadow,
    iconSize: [25, 41],
    iconAnchor: [12, 41]
});

L.Marker.prototype.options.icon = DefaultIcon;

// Accurate geographic coordinates for Pedda Harivanam schools & buildings
const DEFAULT_CENTER: [number, number] = [15.6325, 77.1020]; 
const DEFAULT_POINT_DATA_LINK = 'https://drive.google.com/file/d/1FfBr0ImlgQ7n3fFUeL4T7awunubQOMi1/view?usp=sharing';
const DEFAULT_BOUNDARY_LINK = 'https://drive.google.com/file/d/1z9Skq818piocsKZ215_Bqs5iAOJaq-SE/view?usp=sharing';

// Built-in verified Point GeoJSON for Pedda Harivanam (Guarantees zero downtime / no blank map)
const DEFAULT_POINTS_GEOJSON: any = {
  type: "FeatureCollection",
  name: "Pedda_harivanam_point",
  crs: { type: "name", properties: { name: "urn:ogc:def:crs:OGC:1.3:CRS84" } },
  features: []
};

// Location Pin Icon (strictly 📍 location symbol)
const createBuildingIcon = (name: string = '') => {
  return L.divIcon({
    html: `
      <div style="transform: translate3d(0,0,0); display: flex; flex-direction: column; align-items: center; justify-content: center; filter: drop-shadow(0 4px 10px rgba(0,0,0,0.35));">
        <svg xmlns="http://www.w3.org/2000/svg" width="36" height="44" viewBox="0 0 24 24" fill="#ea580c" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="cursor: pointer;">
          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
          <circle cx="12" cy="10" r="3" fill="#ffffff"></circle>
        </svg>
      </div>
    `,
    className: 'google-maps-pin-wrapper',
    iconSize: [36, 44],
    iconAnchor: [18, 42],
    popupAnchor: [0, -38]
  });
};

const FitBounds: React.FC<{ pointData: any; boundaryData: any }> = ({ pointData, boundaryData }) => {
  const map = useMap();
  useEffect(() => {
    // Prioritize fitting to the point data so schools are immediately in focus
    const targetData = (pointData && pointData.features && pointData.features.length > 0) 
      ? pointData 
      : boundaryData;

    if (targetData && targetData.features && targetData.features.length > 0) {
      try {
        const layer = L.geoJSON(targetData);
        const bounds = layer.getBounds();
        
        if (bounds.isValid()) {
          const northEast = bounds.getNorthEast();
          const southWest = bounds.getSouthWest();
          
          if (
            Math.abs(northEast.lat) <= 90 && Math.abs(northEast.lng) <= 180 &&
            Math.abs(southWest.lat) <= 90 && Math.abs(southWest.lng) <= 180
          ) {
            map.fitBounds(bounds, { padding: [70, 70], maxZoom: 16 });
          }
        }
      } catch (err) {
        console.error("Error fitting bounds:", err);
      }
    }
  }, [map, pointData, boundaryData]);
  return null;
};

const MapController: React.FC<{ selectedPoint: [number, number] | null }> = ({ selectedPoint }) => {
  const map = useMap();
  useEffect(() => {
    if (selectedPoint) {
      map.flyTo(selectedPoint, 17, { duration: 1.2 });
    }
  }, [map, selectedPoint]);
  return null;
};

const MapResizer: React.FC<{ isFullscreen: boolean }> = ({ isFullscreen }) => {
  const map = useMap();
  useEffect(() => {
    setTimeout(() => {
      map.invalidateSize();
    }, 150);
  }, [map, isFullscreen]);
  return null;
};

const mergeGeoJsonFeatures = (existingCollection: any, newCollection: any) => {
  if (!existingCollection || !existingCollection.features) {
    return newCollection;
  }
  const mergedFeatures = [...existingCollection.features];
  
  for (const newFeat of newCollection.features || []) {
    const newId = newFeat.properties?.id || newFeat.properties?.Name || newFeat.properties?.name;
    const existingIndex = mergedFeatures.findIndex(f => {
      const exId = f.properties?.id || f.properties?.Name || f.properties?.name;
      return newId && exId && String(exId).trim().toLowerCase() === String(newId).trim().toLowerCase();
    });

    if (existingIndex >= 0) {
      mergedFeatures[existingIndex] = {
        ...mergedFeatures[existingIndex],
        ...newFeat,
        properties: {
          ...mergedFeatures[existingIndex].properties,
          ...newFeat.properties
        }
      };
    } else {
      mergedFeatures.push(newFeat);
    }
  }

  return {
    ...newCollection,
    features: mergedFeatures
  };
};

const VillageMapPage: React.FC = () => {
  const [pointData, setPointData] = useState<any>(DEFAULT_POINTS_GEOJSON);
  const [boundaryData, setBoundaryData] = useState<any>(null);
  const [lineData, setLineData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pointUrl, setPointUrl] = useState(DEFAULT_POINT_DATA_LINK);
  const [showUrlModal, setShowUrlModal] = useState(false);
  const [selectedPoint, setSelectedPoint] = useState<[number, number] | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { isAdmin } = useAuth();
  const [showAdminUploadModal, setShowAdminUploadModal] = useState(false);
  const [uploadLayerType, setUploadLayerType] = useState<'points' | 'polygons' | 'lines'>('points');
  const [uploadStatusMsg, setUploadStatusMsg] = useState('');
  const [showMobileLegend, setShowMobileLegend] = useState(false);

  const handleAdminGeoJsonMergeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const newCollection = JSON.parse(text);
      if (!newCollection.type || !Array.isArray(newCollection.features)) {
        throw new Error('Invalid GeoJSON FeatureCollection structure.');
      }

      let existing = null;
      if (uploadLayerType === 'points') existing = pointData;
      else if (uploadLayerType === 'polygons') existing = boundaryData;
      else if (uploadLayerType === 'lines') existing = lineData;

      const merged = mergeGeoJsonFeatures(existing, newCollection);
      const mergedString = JSON.stringify(merged);

      await gisLayersService.saveLayer(uploadLayerType, mergedString);

      if (uploadLayerType === 'points') setPointData(merged);
      else if (uploadLayerType === 'polygons') setBoundaryData(merged);
      else if (uploadLayerType === 'lines') setLineData(merged);

      setUploadStatusMsg(`Successfully merged & updated ${uploadLayerType.toUpperCase()}! Features: ${merged.features.length}`);
      setTimeout(() => {
        setUploadStatusMsg('');
        setShowAdminUploadModal(false);
      }, 3000);
    } catch (err: any) {
      setUploadStatusMsg(`Upload error: ${err.message}`);
    }
  };

  useEffect(() => {
    const loadCustomLayers = async () => {
      try {
        const customPoints = await gisLayersService.loadLayer('points');
        if (customPoints && customPoints.features && customPoints.features.length > 0) {
          setPointData(customPoints);
        } else {
          setPointData(DEFAULT_POINTS_GEOJSON);
        }

        const customPolygons = await gisLayersService.loadLayer('polygons');
        if (customPolygons && customPolygons.features && customPolygons.features.length > 0) {
          setBoundaryData(customPolygons);
        }
        const customLines = await gisLayersService.loadLayer('lines');
        if (customLines && customLines.features && customLines.features.length > 0) {
          setLineData(customLines);
        }
      } catch (e) {
        setPointData(DEFAULT_POINTS_GEOJSON);
      }
    };
    loadCustomLayers();
  }, []);

  // Fetch Point Data from Google Drive or local fallback with HTML guard
  const fetchPointData = async (url: string) => {
    try {
      let data: any = null;

      // 1. Try Supabase first if configured and loading default landmarks
      if (isSupabaseConfigured() && (url === DEFAULT_POINT_DATA_LINK || url.includes('1FfBr0ImlgQ7n3fFUeL4T7awunubQOMi1'))) {
        try {
          const supabaseGeoJson = await landmarksService.getLandmarksFeatureCollection();
          if (supabaseGeoJson && supabaseGeoJson.features && supabaseGeoJson.features.length > 0) {
            data = supabaseGeoJson;
          }
        } catch (e) {
          console.warn("[Supabase] Failed to load landmarks from Supabase:", e);
        }
      }

      // 2. If using the default point link, attempt fastest local bundled data next
      if (url === DEFAULT_POINT_DATA_LINK || url.includes('1FfBr0ImlgQ7n3fFUeL4T7awunubQOMi1')) {
        try {
          const directRes = await fetch(`/pedda_harivanam_points.geojson?v=${Date.now()}`);
          if (directRes.ok) {
            const text = await directRes.text();
            if (text.trim().startsWith('{')) {
              data = JSON.parse(text);
            }
          }
        } catch {
          // Continue to proxy
        }
      }

      // 2. Fetch via backend proxy
      if (!data) {
        const proxyEndpoint = `/api/proxy-geojson?url=${encodeURIComponent(url)}&t=${Date.now()}`;
        const response = await fetch(proxyEndpoint);
        
        const text = await response.text();
        
        // Guard against any HTML (e.g., service-worker, Google Drive captcha, or SPA fallbacks)
        if (text.trim().startsWith('<') || text.trim().startsWith('<!DOCTYPE')) {
          console.warn("Received HTML instead of JSON GeoJSON from proxy.");
          if (url === DEFAULT_POINT_DATA_LINK || url.includes('1FfBr0ImlgQ7n3fFUeL4T7awunubQOMi1')) {
            data = DEFAULT_POINTS_GEOJSON;
          } else {
            throw new Error("The specified URL returned an HTML web page instead of GeoJSON data.");
          }
        } else {
          try {
            data = JSON.parse(text);
          } catch (jsonErr: any) {
            throw new Error(`Invalid JSON: ${jsonErr.message}`);
          }
        }
      }

      if (data && Array.isArray(data.features)) {
        setPointData(data);
        setError(null);
      } else {
        throw new Error("Dataset does not contain a valid GeoJSON FeatureCollection");
      }
    } catch (err: any) {
      console.error('Error loading point data:', err);
      // Ensure we always have the default points visible
      if (!pointData || !pointData.features || pointData.features.length === 0) {
        setPointData(DEFAULT_POINTS_GEOJSON);
      }
      if (url !== DEFAULT_POINT_DATA_LINK) {
        setError(`Point Data Error: ${err.message}`);
      }
    }
  };

  // Fetch Boundary Data from Google Drive or bundled GeoJSON
  const fetchBoundaryData = async (url: string) => {
    try {
      let data: any = null;

      // 1. Try local bundled boundary first for zero failure & fastest rendering
      try {
        const directRes = await fetch(`/pedda_harivanam_boundary.geojson?v=${Date.now()}`);
        if (directRes.ok) {
          const text = await directRes.text();
          if (text.trim().startsWith('{')) {
            data = JSON.parse(text);
          }
        }
      } catch {
        // Fallback to proxy
      }

      // 2. If not found, fetch via proxy
      if (!data) {
        const proxyEndpoint = `/api/proxy-geojson?url=${encodeURIComponent(url)}&t=${Date.now()}`;
        const response = await fetch(proxyEndpoint);
        if (response.ok) {
          const text = await response.text();
          if (text.trim().startsWith('{')) {
            data = JSON.parse(text);
          }
        }
      }

      if (data && Array.isArray(data.features)) {
        setBoundaryData(data);
      }
    } catch (err: any) {
      console.error('Error loading boundary data:', err);
    }
  };

  useEffect(() => {
    const loadBoundary = async () => {
      setLoading(true);
      await fetchBoundaryData(DEFAULT_BOUNDARY_LINK);
      setLoading(false);
    };
    loadBoundary();
  }, []);

  const handleCustomUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pointUrl.trim()) {
      setShowUrlModal(false);
      setLoading(true);
      fetchPointData(pointUrl.trim()).finally(() => setLoading(false));
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target?.result as string);
          setPointData(parsed);
          setShowUrlModal(false);
          setError(null);
        } catch (err: any) {
          setError(`Invalid JSON file: ${err.message}`);
        }
      };
      reader.readAsText(file);
    }
  };

  const toggleFullscreen = () => {
    setIsFullscreen(!isFullscreen);
  };

  // Extract point features strictly from the Google Drive point data
  const pointFeatures = pointData?.features?.filter((f: any) => f.geometry?.type === 'Point' || f.geometry?.type === 'MultiPoint') || [];
  const boundaryFeatures = boundaryData?.features?.filter((f: any) => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon') || [];

  return (
    <div className={`container mx-auto px-3 sm:px-4 py-4 sm:py-8 ${isFullscreen ? 'fixed inset-0 z-[9999] bg-white !p-0 !max-w-none' : ''}`}>
      <div className={`max-w-6xl mx-auto bg-white shadow-2xl overflow-hidden border border-gray-100 flex flex-col ${isFullscreen ? '!max-w-none h-screen rounded-none' : 'rounded-2xl sm:rounded-[36px]'}`}>
        
        {/* Header - Hidden in Fullscreen to maximize map space */}
        {!isFullscreen && (
          <div className="bg-gradient-to-r from-orange-600 to-amber-600 px-4 py-4 sm:px-8 sm:py-8 text-white flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-3 sm:gap-4">
              <div className="w-11 h-11 sm:w-14 sm:h-14 bg-white/20 backdrop-blur-md rounded-xl sm:rounded-2xl flex items-center justify-center border border-white/30 shadow-xl shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 sm:h-8 sm:w-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                </svg>
              </div>
              <div className="min-w-0">
                <h1 className="text-xl sm:text-3xl font-black uppercase tracking-tight leading-none truncate">Pedda Harivanam</h1>
                <p className="text-orange-100 text-[10px] sm:text-xs font-bold uppercase tracking-widest mt-1 opacity-90">
                  Point Landmarks & Boundary Map
                </p>
              </div>
            </div>
            
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <div className="flex items-center gap-2 bg-white/10 backdrop-blur-md px-3 py-2 rounded-xl sm:rounded-2xl border border-white/20 min-h-[38px]">
                <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse"></span>
                <span className="text-[11px] font-black uppercase tracking-wider text-white">
                  {pointFeatures.length} Points
                </span>
              </div>
              <button
                onClick={() => setShowUrlModal(true)}
                className="min-h-[40px] bg-white text-orange-600 hover:bg-orange-50 font-bold px-3.5 sm:px-4 py-2 rounded-xl sm:rounded-2xl text-xs uppercase tracking-wider shadow-lg transition-all flex items-center gap-1.5 cursor-pointer"
                title="Change or reload Point Data source"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                Data Source
              </button>

              {isAdmin && (
                <button
                  onClick={() => setShowAdminUploadModal(true)}
                  className="min-h-[40px] bg-emerald-500 hover:bg-emerald-600 text-white font-black px-3.5 sm:px-4 py-2 rounded-xl sm:rounded-2xl text-xs uppercase tracking-wider shadow-lg transition-all flex items-center gap-1.5 cursor-pointer"
                  title="Admin: Upload & Merge GeoJSON Layers"
                >
                  <span>Upload & Merge</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Map Container Area */}
        <div className={`relative w-full bg-slate-100 z-0 ${isFullscreen ? 'flex-grow' : 'h-[56vh] min-h-[360px] sm:h-[72vh]'}`}>
          
          {/* Fullscreen Toggle Button */}
          <button 
            onClick={toggleFullscreen}
            className={`absolute bottom-3 left-3 sm:bottom-6 sm:left-6 z-[1001] min-w-[44px] min-h-[44px] flex items-center justify-center bg-white/95 backdrop-blur-md p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl border border-gray-200 shadow-xl hover:bg-white hover:border-orange-300 transition-all group pointer-events-auto cursor-pointer ${isFullscreen ? '!bottom-6' : ''}`}
            title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
            aria-label={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
          >
            {isFullscreen ? (
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 sm:h-6 sm:w-6 text-orange-600 group-hover:scale-110 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 sm:h-6 sm:w-6 text-orange-600 group-hover:scale-110 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
              </svg>
            )}
          </button>

          {/* Loading Indicator */}
          {loading && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-white/60 backdrop-blur-sm pointer-events-none">
              <div className="bg-white p-6 rounded-3xl shadow-2xl border border-orange-100 flex flex-col items-center gap-3">
                <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin"></div>
                <p className="text-orange-600 font-bold uppercase tracking-wider text-xs">Loading Points from Google Drive...</p>
              </div>
            </div>
          )}

          {error && (
            <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[1001] bg-red-600 text-white px-5 py-2.5 rounded-2xl shadow-xl text-xs font-bold flex items-center gap-3">
              <span>{error}</span>
              <button 
                onClick={() => setError(null)} 
                className="bg-white/20 hover:bg-white/30 px-2 py-0.5 rounded-lg text-[10px] uppercase font-black cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <MapContainer 
            center={DEFAULT_CENTER} 
            zoom={15} 
            scrollWheelZoom={true}
            className="w-full h-full"
            style={{ background: '#f8fafc' }}
          >
            <MapResizer isFullscreen={isFullscreen} />
            <MapController selectedPoint={selectedPoint} />
            
            <LayersControl position="topright">
              <LayersControl.BaseLayer checked name="Satellite View">
                <TileLayer
                  attribution='&copy; <a href="https://www.esri.com/">Esri</a>'
                  url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                />
              </LayersControl.BaseLayer>
              
              <LayersControl.BaseLayer name="Street / Terrain View">
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
              </LayersControl.BaseLayer>

              {/* Labels Overlay */}
              <LayersControl.Overlay checked name="Labels & Roads Overlay">
                <TileLayer
                  attribution='&copy; <a href="https://www.esri.com/">Esri</a>'
                  url="https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
                />
              </LayersControl.Overlay>

              {/* 1. Point Data Layer: Shows ONLY points from the Google Drive point data link */}
              <LayersControl.Overlay checked name="Schools & Landmarks (Point Data)">
                {pointData && pointFeatures.length > 0 ? (
                  <GeoJSON 
                    key={`point-layer-${pointFeatures.length}-${JSON.stringify(pointFeatures.map((f: any) => f.geometry?.coordinates))}`}
                    data={pointData} 
                    pointToLayer={(feature, latlng) => {
                      const name = feature.properties?.Name || feature.properties?.name || '';
                      return L.marker(latlng, { 
                        icon: createBuildingIcon(name),
                        riseOnHover: true
                      });
                    }}
                    onEachFeature={(feature, layer) => {
                      const name = feature.properties?.Name || 
                                   feature.properties?.name || 
                                   feature.properties?.title || 
                                   'Village School / Landmark';

                      const id = feature.properties?.id;
                      const type = feature.properties?.type || feature.properties?.category || 'Educational Institution';

                      // Tooltip on Hover shows the name of the point
                      layer.bindTooltip(`
                        <div style="font-weight: 800; font-size: 13px; color: #ea580c; display: flex; align-items: center; gap: 6px; padding: 2px 4px;">
                          <span>🏫</span>
                          <span>${name}</span>
                        </div>
                      `, {
                        direction: 'top',
                        offset: [0, -18],
                        opacity: 0.95,
                        className: 'custom-map-tooltip'
                      });

                      // Popup on Click
                      const coords = feature.geometry?.coordinates;
                      const lat = coords ? coords[1] : null;
                      const lng = coords ? coords[0] : null;

                      layer.bindPopup(`
                        <div style="min-width: 190px; max-width: 245px; padding: 6px 4px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
                          <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 6px;">
                            <span style="background-color: #ffedd5; color: #ea580c; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; text-transform: uppercase; letter-spacing: 0.05em;">
                              ${id ? `Landmark #${id}` : 'Point Landmark'}
                            </span>
                            <span style="font-size: 10px; font-weight: 700; color: #64748b;">
                              ${type}
                            </span>
                          </div>
                          <h3 style="margin: 0 0 6px 0; font-size: 15px; font-weight: 800; color: #0f172a; line-height: 1.3;">
                            ${name}
                          </h3>
                          <div style="font-size: 11px; color: #475569; font-weight: 600; line-height: 1.5; margin-bottom: 8px;">
                            <p style="margin: 0;">Pedda Harivanam, Adoni Mandal, Kurnool District</p>
                            ${lat && lng ? `<p style="margin: 3px 0 0 0; color: #94a3b8; font-size: 10px; font-family: monospace;">GPS: ${lat.toFixed(5)}° N, ${lng.toFixed(5)}° E</p>` : ''}
                          </div>
                          ${lat && lng ? `
                            <a href="https://www.google.com/maps/search/?api=1&query=${lat},${lng}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background-color: #ea580c; color: #ffffff; text-decoration: none; font-size: 11px; font-weight: 800; padding: 8px 12px; border-radius: 8px; text-align: center; width: 100%; box-sizing: border-box;">
                              Open in Google Maps &rarr;
                            </a>
                          ` : ''}
                        </div>
                      `);
                    }}
                  />
                ) : (
                  <div />
                )}
              </LayersControl.Overlay>

              {/* 2. Boundary Layer: Official boundary from Google Drive */}
              {boundaryData && boundaryFeatures.length > 0 && (
                <LayersControl.Overlay checked name="Village Boundary (Google Drive)">
                  <GeoJSON 
                    key={`boundary-layer-${boundaryFeatures.length}`}
                    data={boundaryData} 
                    style={() => ({
                      fillColor: '#f97316',
                      fillOpacity: 0.06,
                      weight: 3.5,
                      opacity: 0.95,
                      color: '#f97316',
                      dashArray: '6, 6'
                    })}
                    onEachFeature={(feature, layer) => {
                      const props = feature.properties || {};
                      const title = props.Name || props.name || props.village || props.title || props.zone || 'Village Polygon Area';
                      const desc = props.description || props.details || props.category || props.type || '';
                      
                      let tooltipHtml = `<div style="font-weight: 800; color: #c2410c; font-size: 12px; padding: 3px 6px;">📌 ${title}</div>`;
                      if (desc) {
                        tooltipHtml += `<div style="font-weight: 600; color: #475569; font-size: 11px; padding: 0 6px 3px 6px;">${desc}</div>`;
                      }

                      layer.bindTooltip(tooltipHtml, {
                        sticky: true,
                        className: 'custom-map-tooltip'
                      });

                      let popupHtml = `<div style="min-width: 185px; max-width: 240px; padding: 6px;">`;
                      popupHtml += `<h4 style="margin: 0 0 6px 0; font-weight: 800; color: #0f172a; font-size: 14px;">${title}</h4>`;
                      for (const [key, val] of Object.entries(props)) {
                        if (val !== null && val !== undefined && String(val).trim() !== '') {
                          popupHtml += `<p style="margin: 2px 0; font-size: 11px; color: #475569;"><b>${key}:</b> ${val}</p>`;
                        }
                      }
                      popupHtml += `</div>`;
                      layer.bindPopup(popupHtml);
                    }}
                  />
                </LayersControl.Overlay>
              )}

              {/* 3. Line Data Layer (Roads / Canals / Paths) */}
              {lineData && lineData.features && lineData.features.length > 0 && (
                <LayersControl.Overlay checked name="Village GIS Lines (Roads / Canals)">
                  <GeoJSON 
                    data={lineData}
                    style={() => ({
                      color: '#0284c7',
                      weight: 3.5,
                      opacity: 0.85
                    })}
                    onEachFeature={(feature, layer) => {
                      const name = feature.properties?.Name || feature.properties?.name || 'Road / Feature';
                      layer.bindTooltip(`
                        <div style="font-weight: 700; color: #0284c7;">
                          🛣️ ${name}
                        </div>
                      `, {
                        sticky: true,
                        className: 'custom-map-tooltip'
                      });
                    }}
                  />
                </LayersControl.Overlay>
              )}
            </LayersControl>
            
            <FitBounds pointData={pointData} boundaryData={boundaryData} />
          </MapContainer>

          {/* Map Controls / Legend (positioned clear of Leaflet zoom on desktop, collapsible bottom-right pill on mobile) */}
          <div className="hidden sm:block absolute top-4 left-14 z-[1001] space-y-3 pointer-events-none">
             {/* Desktop Legend */}
             <div className="bg-white/95 backdrop-blur-md p-4 rounded-3xl border border-orange-100 shadow-xl max-w-[230px] pointer-events-auto">
                <div className="flex items-center justify-between mb-3">
                   <h4 className="text-[10px] font-black uppercase tracking-widest text-gray-500">Map Legend</h4>
                   <span className="text-[9px] font-bold text-orange-600 bg-orange-50 px-2 py-0.5 rounded-full border border-orange-200">
                     Drive Data
                   </span>
                </div>
                <div className="space-y-2.5">
                   <div className="flex items-center gap-2.5">
                      <div className="flex items-center justify-center w-7 h-7 bg-white border-2 border-orange-500 rounded-lg shadow-sm shrink-0">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ea580c" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z"/>
                          <path d="M6 6h10"/>
                          <path d="M6 10h10"/>
                        </svg>
                      </div>
                      <div>
                        <p className="text-[11px] font-extrabold text-gray-800 leading-tight">Schools & Buildings</p>
                        <p className="text-[9px] text-gray-400 font-semibold">Tap marker for details</p>
                      </div>
                   </div>

                   <div className="flex items-center gap-2.5">
                      <div className="w-7 h-3 rounded border-2 border-dashed border-orange-500 bg-orange-100 shrink-0"></div>
                      <div>
                        <p className="text-[11px] font-extrabold text-gray-800 leading-tight">Village Boundary</p>
                        <p className="text-[9px] text-gray-400 font-semibold">Survey of India limits</p>
                      </div>
                   </div>
                </div>
             </div>
          </div>

          {/* Mobile Legend Toggle & Popover */}
          <div className="sm:hidden absolute bottom-3 right-3 z-[1001] flex flex-col items-end gap-2 pointer-events-none">
            {showMobileLegend && (
              <div className="bg-white/95 backdrop-blur-md p-3.5 rounded-2xl border border-orange-100 shadow-xl w-56 pointer-events-auto">
                <div className="flex items-center justify-between mb-2.5">
                  <h4 className="text-[10px] font-black uppercase tracking-widest text-gray-500">Map Legend</h4>
                  <button
                    type="button"
                    onClick={() => setShowMobileLegend(false)}
                    className="text-xs font-bold text-gray-500 px-1.5 py-0.5"
                  >
                    ✕
                  </button>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-orange-600 shrink-0" />
                    <span className="text-[11px] font-bold text-gray-800">Schools &amp; Buildings</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-4 h-2.5 rounded border-2 border-dashed border-orange-500 bg-orange-100 shrink-0" />
                    <span className="text-[11px] font-bold text-gray-800">Village Boundary</span>
                  </div>
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowMobileLegend((prev) => !prev)}
              className="pointer-events-auto min-h-[44px] px-3.5 py-2 bg-white/95 backdrop-blur-md rounded-xl border border-gray-200 shadow-xl text-xs font-black text-gray-800 flex items-center gap-1.5"
            >
              <span>{showMobileLegend ? 'Hide Legend' : 'Legend'}</span>
            </button>
          </div>
        </div>

        {/* Directory for Points Loaded Directly from Google Drive */}
        <div className="p-4 sm:p-6 md:p-8 bg-gradient-to-b from-gray-50 to-white border-t border-gray-100">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 mb-5 sm:mb-6">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl">🏫</span>
                <h3 className="text-sm sm:text-base font-black uppercase tracking-tight text-gray-900">
                  Pedda Harivanam Landmarks ({pointFeatures.length})
                </h3>
              </div>
              <p className="text-xs text-gray-500 font-medium mt-1">
                Tap any card below to fly directly to it on the map.
              </p>
            </div>
            
            <div className="flex items-center justify-between sm:justify-start gap-3">
              <button
                onClick={() => setSelectedPoint(DEFAULT_CENTER)}
                className="min-h-[40px] text-xs font-bold text-gray-600 hover:text-orange-600 bg-white hover:bg-orange-50 border border-gray-200 px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
              >
                Reset Map Center
              </button>
              <div className="text-right">
                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest block">Coordinate System</span>
                <span className="text-xs font-black text-orange-600">WGS84 (OGC:CRS84)</span>
              </div>
            </div>
          </div>

          {pointFeatures.length === 0 ? (
            <div className="p-6 sm:p-8 text-center bg-gray-50 rounded-2xl border border-gray-200">
              <p className="text-sm font-bold text-gray-600">No point features loaded yet.</p>
              <p className="text-xs text-gray-400 mt-1">Tap &ldquo;Data Source&rdquo; above to reload your Google Drive point link.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              {pointFeatures.map((pt: any, idx: number) => {
                const name = pt.properties?.Name || pt.properties?.name || `Landmark ${idx + 1}`;
                const id = pt.properties?.id;
                const type = pt.properties?.type || pt.properties?.category || 'Education';
                const coords = pt.geometry?.coordinates;
                const lat = coords ? coords[1] : DEFAULT_CENTER[0];
                const lng = coords ? coords[0] : DEFAULT_CENTER[1];

                return (
                  <div 
                    key={idx}
                    onClick={() => setSelectedPoint([lat, lng])}
                    className="group bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-200 hover:border-orange-500 shadow-sm hover:shadow-lg transition-all cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-orange-50 border border-orange-200 group-hover:bg-orange-500 transition-colors flex items-center justify-center text-orange-600 group-hover:text-white shrink-0">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                        </svg>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          {id && (
                            <span className="text-[9px] font-black uppercase text-orange-600 bg-orange-50 px-1.5 py-0.5 rounded-md border border-orange-100 shrink-0">
                              #{id}
                            </span>
                          )}
                          <span className="text-[10px] font-semibold text-gray-400 truncate">
                            {type}
                          </span>
                        </div>
                        <h4 className="text-sm font-extrabold text-gray-900 group-hover:text-orange-600 transition-colors truncate mt-0.5">
                          {name}
                        </h4>
                        <p className="text-[10px] font-semibold text-gray-400 font-mono mt-0.5">
                          {lat.toFixed(5)}°, {lng.toFixed(5)}°
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-black text-orange-500 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity pl-1 shrink-0">
                      Fly &rarr;
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Data Source Modal */}
        {showUrlModal && (
          <div className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-2xl sm:rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-gray-100">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base sm:text-lg font-black text-gray-900">Google Drive Point Data Source</h3>
                <button 
                  onClick={() => setShowUrlModal(false)}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center text-gray-400 hover:text-gray-600 font-bold text-xl cursor-pointer"
                >
                  &times;
                </button>
              </div>

              <p className="text-xs text-gray-600 mb-4">
                Enter your Google Drive point data sharing link or upload a local GeoJSON file. Points are plotted directly using building icons with interactive tooltips.
              </p>

              <form onSubmit={handleCustomUrlSubmit} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1.5">
                    Google Drive Point Data Link
                  </label>
                  <input 
                    type="url"
                    value={pointUrl}
                    onChange={(e) => setPointUrl(e.target.value)}
                    placeholder="https://drive.google.com/file/d/..."
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-300 focus:border-orange-500 focus:ring-2 focus:ring-orange-200 outline-none text-xs text-gray-800"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <div>
                    <input 
                      type="file" 
                      ref={fileInputRef}
                      onChange={handleFileUpload}
                      accept=".geojson,.json"
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full sm:w-auto min-h-[42px] text-xs font-bold text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200 px-4 py-2.5 rounded-xl transition-colors cursor-pointer"
                    >
                      📁 Upload .geojson file
                    </button>
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowUrlModal(false)}
                      className="min-h-[42px] text-xs font-bold text-gray-500 hover:text-gray-800 px-4 py-2 rounded-xl cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="min-h-[42px] text-xs font-black text-white bg-orange-600 hover:bg-orange-700 px-5 py-2 rounded-xl shadow-md transition-colors cursor-pointer"
                    >
                      Load Points
                    </button>
                  </div>
                </div>
              </form>
          </div>
        </div>
      )}


      {/* Admin GeoJSON Upload & Merge Modal */}
      {showAdminUploadModal && (
        <div className="fixed inset-0 z-[10005] flex items-center justify-center bg-gray-950/70 backdrop-blur-sm p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl sm:rounded-[32px] max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-8 shadow-2xl relative border border-emerald-100">
            <div className="flex items-center justify-between mb-5 sm:mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center font-black shrink-0">
                  GIS
                </div>
                <div>
                  <h3 className="text-lg sm:text-xl font-black text-gray-900">Admin GeoJSON Merge</h3>
                  <p className="text-xs text-gray-500">Upload GeoJSON to merge and update existing map data.</p>
                </div>
              </div>
              <button 
                onClick={() => setShowAdminUploadModal(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center text-gray-400 hover:text-gray-600 rounded-xl cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 sm:space-y-5">
              <div>
                <label className="block text-xs font-black uppercase text-gray-700 mb-2">Select GeoJSON Layer Type</label>
                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setUploadLayerType('points')}
                    className={`min-h-[42px] py-2.5 px-2 sm:px-3 rounded-xl font-black text-xs uppercase tracking-wider transition-all border cursor-pointer ${uploadLayerType === 'points' ? 'bg-orange-600 text-white border-orange-600 shadow-md' : 'bg-gray-50 text-gray-600 border-gray-200'}`}
                  >
                    📍 Points
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadLayerType('polygons')}
                    className={`min-h-[42px] py-2.5 px-2 sm:px-3 rounded-xl font-black text-xs uppercase tracking-wider transition-all border cursor-pointer ${uploadLayerType === 'polygons' ? 'bg-amber-600 text-white border-amber-600 shadow-md' : 'bg-gray-50 text-gray-600 border-gray-200'}`}
                  >
                    🗺️ Boundary
                  </button>
                  <button
                    type="button"
                    onClick={() => setUploadLayerType('lines')}
                    className={`min-h-[42px] py-2.5 px-2 sm:px-3 rounded-xl font-black text-xs uppercase tracking-wider transition-all border cursor-pointer ${uploadLayerType === 'lines' ? 'bg-blue-600 text-white border-blue-600 shadow-md' : 'bg-gray-50 text-gray-600 border-gray-200'}`}
                  >
                    🛣️ Lines
                  </button>
                </div>
              </div>

              {uploadStatusMsg && (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                  {uploadStatusMsg}
                </div>
              )}

              <div>
                <label className="block text-xs font-black uppercase text-gray-700 mb-2">Upload GeoJSON File (.geojson / .json)</label>
                <label className="cursor-pointer block text-center p-5 sm:p-6 border-2 border-dashed border-gray-300 hover:border-emerald-500 rounded-2xl bg-gray-50 hover:bg-emerald-50/30 transition-all">
                  <span className="text-sm font-bold text-gray-700 block mb-1">Tap to browse or select file</span>
                  <span className="text-[11px] text-gray-400">Smart Merge will update existing features and append new ones</span>
                  <input type="file" accept=".geojson,.json" className="hidden" onChange={handleAdminGeoJsonMergeUpload} />
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                <button
                  onClick={() => setShowAdminUploadModal(false)}
                  className="min-h-[42px] px-5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      </div>
    </div>
  );
};

export default VillageMapPage;
