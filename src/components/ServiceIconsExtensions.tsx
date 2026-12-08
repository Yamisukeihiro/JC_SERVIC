// Compatibility exports. All visual identity now uses the same dispatcher.
import React from 'react';
import {BrandIconBadge, GoogleIcon, NordVPNIcon, ICloudIcon, DuolingoIcon, NotionIcon, CursorIcon, Microsoft365Icon} from './ServiceIcons';
export {NordVPNIcon,ICloudIcon,DuolingoIcon,NotionIcon,CursorIcon};
export const ExtendedBrandIconBadge=BrandIconBadge;
export const GoogleOneIcon:React.FC<{className?:string;size?:number}>=({className})=><BrandIconBadge iconKey="google-one" className={className}/>;
export const AirPodsIcon:React.FC<{className?:string;size?:number}>=({className})=><BrandIconBadge iconKey="airpods" className={className}/>;
export const MicrosoftOfficeIcon=Microsoft365Icon;
