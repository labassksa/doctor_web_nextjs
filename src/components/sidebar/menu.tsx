"use client";
import React, { useEffect, useState } from "react";
import NavLink from "./navlink";
import HomeIcon from "@mui/icons-material/Home";
import AssignmentIcon from "@mui/icons-material/Assignment";
import AttachMoneyIcon from "@mui/icons-material/AttachMoney";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import { readScheduledFlag } from "../../app/appointments/_controllers/appointments";

interface MenuProps {
  currentPath: string;
}

const Menu: React.FC<MenuProps> = ({ currentPath }) => {
  const isActive = (href: string) => currentPath === href;
  const [scheduled, setScheduled] = useState(false);
  useEffect(() => { setScheduled(readScheduledFlag() === true); }, [currentPath]);

  return (
    <nav className="mt-10 flex flex-col w-full">
      {!scheduled && <NavLink href="/" icon={HomeIcon} label="Feed" active={isActive("/")} />}
      <NavLink href="/appointments" icon={CalendarMonthIcon} label="المواعيد" active={isActive("/appointments")} />
      <NavLink
        href="/myConsultations"
        icon={AssignmentIcon}
        label="My Consultations"
        active={isActive("/myConsultations")}
      />
      <NavLink
        href="/income"
        icon={AttachMoneyIcon}
        label="Income"
        active={isActive("/income")}
      />
    </nav>
  );
};

export default Menu;
